import {
  CURRENT_VERSION,
  DEFAULT_LIMITS,
  ProjectError,
  parseJson,
  type Dataset,
  type Field,
  type Json,
} from '@koxora/project';

export const MAX_JSON_DATA_BYTES = 2 * 1024 * 1024;
const maxTables = 128;
const maxRows = 5_000;
const maxColumns = 128;
const maxCells = 100_000;
const maxCellLength = 16_384;
const maxNameLength = 4_096;
const jsonLimits = {
  ...DEFAULT_LIMITS,
  jsonBytes: MAX_JSON_DATA_BYTES,
  // A saved dataset adds its own wrapper around the row values.
  depth: DEFAULT_LIMITS.depth - 2,
  values: 200_000,
};

type JsonRecord = { [key: string]: Json };

interface JsonDatasetField extends Pick<Field, 'name' | 'type' | 'nullable'> {
  path: string;
}

export interface JsonDatasetTable {
  path: string;
  fields: readonly JsonDatasetField[];
  rows: readonly (readonly Json[])[];
}

export interface JsonDataFile {
  tables: readonly { path: string }[];
  readTable: (path: string) => JsonDatasetTable;
}

export class JsonDataError extends Error {
  constructor(
    public readonly code:
      | 'jsonSyntax'
      | 'jsonShape'
      | 'jsonNumber'
      | 'jsonText'
      | 'encoding'
      | 'limit'
      | 'title'
      | 'empty'
      | 'jsonSelection',
  ) {
    super(code);
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pointer(path: string, key: string): string {
  return `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
}

function findTables(
  value: unknown,
  path: string,
  tables: Map<string, JsonRecord[]>,
) {
  if (Array.isArray(value)) {
    if (!value.length || !value.every(isRecord)) return;
    if (tables.size >= maxTables || path.length > maxNameLength)
      throw new JsonDataError('limit');
    tables.set(path, value);
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value))
      findTables(child, pointer(path, key), tables);
  }
}

function flattenRecord(
  record: JsonRecord,
  parentPath: string,
  parentName: string,
  cell: (path: string, name: string, value: Json) => void,
) {
  for (const [key, value] of Object.entries(record)) {
    const path = pointer(parentPath, key);
    // Quoted segments distinguish keys with dots, whitespace or punctuation.
    const label =
      /^[\p{L}\p{N}_ -]+$/u.test(key) && key.trim() === key
        ? key
        : JSON.stringify(key);
    const name = parentName ? `${parentName}.${label}` : label;
    if (path.length > maxNameLength || name.length > maxNameLength)
      throw new JsonDataError('limit');
    if (isRecord(value) && Object.keys(value).length)
      flattenRecord(value, path, name, cell);
    else cell(path, name, value);
  }
}

function cellType(value: Exclude<Json, null>): Field['type'] {
  if (typeof value === 'object') return 'json';
  if (typeof value === 'number') return 'number';
  return typeof value === 'boolean' ? 'boolean' : 'string';
}

function describeTable(path: string, records: JsonRecord[]): JsonDatasetTable {
  if (records.length > maxRows) throw new JsonDataError('limit');
  const columns = new Map<
    string,
    {
      name: string;
      index: number;
      type: Field['type'] | null;
      nonNull: number;
    }
  >();
  const rows = records.map((record) => {
    const row: Json[] = [];
    flattenRecord(record, '', '', (fieldPath, name, value) => {
      let column = columns.get(fieldPath);
      if (!column) {
        if (
          columns.size >= maxColumns ||
          (columns.size + 1) * records.length > maxCells
        )
          throw new JsonDataError('limit');
        column = { name, index: columns.size, type: null, nonNull: 0 };
        columns.set(fieldPath, column);
      }
      if (value !== null) {
        const type = cellType(value);
        if (
          typeof value === 'string' &&
          (value.includes('\0') || /\p{Surrogate}/u.test(value))
        )
          throw new JsonDataError('jsonText');
        if (
          (type === 'json' && JSON.stringify(value).length > maxCellLength) ||
          (typeof value === 'string' && value.length > maxCellLength)
        )
          throw new JsonDataError('limit');
        column.type = !column.type || column.type === type ? type : 'json';
        column.nonNull++;
      }
      row[column.index] = value;
    });
    return row;
  });
  if (!columns.size) throw new JsonDataError('empty');
  const fields: JsonDatasetField[] = Array.from(
    columns,
    ([fieldPath, field]) => ({
      path: fieldPath,
      name: field.name,
      type: field.type ?? 'string',
      nullable: field.nonNull !== records.length,
    }),
  );
  return {
    path,
    fields,
    rows: rows.map((row) => fields.map((_, index) => row[index] ?? null)),
  };
}

// Share the array import's resource budget across all records, including
// the enclosing array. Split on LF bytes before decoding to keep UTF-8 strict.
function parseLines(bytes: Uint8Array) {
  if (bytes.length > MAX_JSON_DATA_BYTES) throw new JsonDataError('limit');
  const records: JsonRecord[] = [];
  const values = { left: jsonLimits.values - 1 };
  const limits = { ...jsonLimits, depth: jsonLimits.depth - 1 };
  for (let start = 0; start < bytes.length;) {
    const newline = bytes.indexOf(10, start);
    const end = newline === -1 ? bytes.length : newline;
    const line = bytes.subarray(start, end);
    start = end + 1;
    if (line.every((byte) => byte === 32 || byte === 9 || byte === 13))
      continue;
    if (records.length >= maxRows) throw new JsonDataError('limit');
    const record = parseJson(line, '$', limits, values, {
      rejectRoundedNumbers: true,
    });
    if (!isRecord(record)) throw new JsonDataError('jsonShape');
    records.push(record);
  }
  return records;
}

export function openJsonData(
  bytes: Uint8Array,
  format: 'json' | 'lines' = 'json',
): JsonDataFile {
  let value: unknown;
  try {
    value =
      format === 'lines'
        ? parseLines(bytes)
        : parseJson(bytes, '$', jsonLimits, undefined, {
            rejectRoundedNumbers: true,
          });
  } catch (error) {
    if (!(error instanceof ProjectError)) throw error;
    if (error.code === 'tooLarge') throw new JsonDataError('limit');
    if (error.reason === 'utf8') throw new JsonDataError('encoding');
    if (error.reason === 'number') throw new JsonDataError('jsonNumber');
    throw new JsonDataError('jsonSyntax');
  }
  if (Array.isArray(value) && !value.length) throw new JsonDataError('empty');
  const tables = new Map<string, JsonRecord[]>();
  findTables(value, '', tables);
  if (!tables.size) throw new JsonDataError('jsonShape');
  return {
    tables: Array.from(tables.keys(), (path) => ({ path })),
    readTable(path) {
      const records = tables.get(path);
      if (!records) throw new JsonDataError('jsonSelection');
      return describeTable(path, records);
    },
  };
}

export function createJsonDataset(
  table: JsonDatasetTable,
  options: { title: string; include?: readonly string[]; makeId: () => string },
): Dataset {
  const title = options.title.trim();
  if (
    !title ||
    title.length > maxNameLength ||
    Array.from(title).some(
      (value) => value.charCodeAt(0) < 32 || value.charCodeAt(0) === 127,
    )
  )
    throw new JsonDataError('title');
  if (!table.rows.length) throw new JsonDataError('empty');
  const include = options.include && new Set(options.include);
  const selected = table.fields.flatMap((field, index) =>
    !include || include.has(field.path) ? [{ field, index }] : [],
  );
  if (
    !selected.length ||
    (options.include && selected.length !== options.include.length)
  )
    throw new JsonDataError('jsonSelection');
  const id = options.makeId();
  const fields: Field[] = selected.map(({ field }) => ({
    id: options.makeId(),
    name: field.name,
    type: field.type,
    nullable: field.nullable,
    extensions: {},
  }));
  const dataset: Dataset = {
    id,
    schemaVersion: CURRENT_VERSION,
    title,
    fields,
    rows: table.rows.map((row) =>
      Object.fromEntries(
        selected.map(({ index }, at) => {
          const value = row[index] ?? null;
          return [
            fields[at].id,
            typeof value === 'object' ? structuredClone(value) : value,
          ];
        }),
      ),
    ),
    source: { format: 'json', path: table.path },
    extensions: {},
  };
  if (
    new TextEncoder().encode(JSON.stringify(dataset)).byteLength >
    DEFAULT_LIMITS.jsonBytes
  )
    throw new JsonDataError('limit');
  return dataset;
}
