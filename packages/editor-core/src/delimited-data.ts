import {
  CURRENT_VERSION,
  DEFAULT_LIMITS,
  type Dataset,
  type Field,
} from '@koxora/project';
import type { OdsSheet } from './ods-data';
import type { XlsxSheet } from './xlsx-data';

export const MAX_DELIMITED_BYTES = 2 * 1024 * 1024;
const maxRows = 5_000;
const maxColumns = 128;
const maxCells = 100_000;
const maxCellLength = 16_384;
const maxNameLength = 4_096;
const delimiters = [',', ';', '\t'] as const;

export type Delimiter = (typeof delimiters)[number];
export type DelimitedEncoding =
  'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';
export type EditableType = 'string' | 'number' | 'boolean' | 'date';
export interface DelimitedSheet {
  /** Original file rows for tables with a separate Markdown alignment row. */
  sourceRows?: number[];
  delimiter: Delimiter;
  encoding: DelimitedEncoding;
  rows: string[][];
}
type SpreadsheetSheet = XlsxSheet | OdsSheet;
export type TabularSheet = DelimitedSheet | SpreadsheetSheet;

export class DelimitedDataError extends Error {
  constructor(
    public readonly code:
      'empty' | 'encoding' | 'syntax' | 'columns' | 'limit' | 'value' | 'title',
    public readonly row?: number,
    public readonly column?: number,
  ) {
    super(code);
  }
}

function decode(bytes: Uint8Array, allowWindows1252: boolean) {
  let encoding: DelimitedEncoding = 'utf-8';
  let bom = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bom = 3;
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    encoding = 'utf-16le';
    bom = 2;
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    encoding = 'utf-16be';
    bom = 2;
  }

  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(
      bytes.subarray(bom),
    );
  } catch {
    if (bom || !allowWindows1252) throw new DelimitedDataError('encoding');
    encoding = 'windows-1252';
    text = new TextDecoder(encoding).decode(bytes);
  }
  if (text.includes('\0')) throw new DelimitedDataError('encoding');
  return { text, encoding };
}

type Candidate =
  | {
      delimiter: Delimiter;
      separators: number;
      rows: string[][];
      error?: never;
    }
  | {
      delimiter: Delimiter;
      separators: number;
      error: DelimitedDataError;
      rows?: never;
    };

/** Track unquoted separators even for an invalid candidate, so ragged input cannot turn into one column. */
function readRecords(text: string, delimiter: Delimiter): Candidate {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let state: 'start' | 'plain' | 'quoted' | 'closed' = 'start';
  let cells = 0;
  let separators = 0;

  function append(character: string) {
    if (field.length >= maxCellLength)
      throw new DelimitedDataError('limit', rows.length + 1, row.length + 1);
    field += character;
  }

  function finishField() {
    if (row.length >= maxColumns || cells >= maxCells)
      throw new DelimitedDataError('limit', rows.length + 1, row.length + 1);
    row.push(field);
    cells++;
    field = '';
    state = 'start';
  }

  function finishRecord() {
    // Physically empty lines have no fields. Quoted empty values and trailing fields are retained.
    if (row.length === 0 && state === 'start') return;
    finishField();
    if (rows.length >= maxRows)
      throw new DelimitedDataError('limit', rows.length + 1);
    rows.push(row);
    row = [];
  }

  try {
    for (let i = 0; i < text.length; i++) {
      const character = text[i];
      if (state === 'quoted') {
        if (character !== '"') append(character);
        else if (text[i + 1] === '"') {
          append('"');
          i++;
        } else state = 'closed';
      } else if (character === delimiter) {
        separators++;
        finishField();
      } else if (character === '\r' || character === '\n') {
        finishRecord();
        if (character === '\r' && text[i + 1] === '\n') i++;
      } else if (character === '"' && state === 'start') state = 'quoted';
      else {
        if (state === 'closed' || character === '"')
          throw new DelimitedDataError(
            'syntax',
            rows.length + 1,
            row.length + 1,
          );
        append(character);
        state = 'plain';
      }
    }
    if (state === 'quoted')
      throw new DelimitedDataError('syntax', rows.length + 1, row.length + 1);
    finishRecord();
    if (rows.length === 0) throw new DelimitedDataError('empty');
    const width = rows[0].length;
    const mismatch = rows.findIndex((record) => record.length !== width);
    if (mismatch !== -1)
      throw new DelimitedDataError(
        'columns',
        mismatch + 1,
        Math.min(width, rows[mismatch].length) + 1,
      );
    return { delimiter, separators, rows };
  } catch (error) {
    if (!(error instanceof DelimitedDataError)) throw error;
    return { delimiter, separators, error };
  }
}

export function parseDelimited(
  bytes: Uint8Array,
  delimiter?: Delimiter,
  options?: { allowWindows1252?: boolean },
): DelimitedSheet {
  if (bytes.byteLength > MAX_DELIMITED_BYTES)
    throw new DelimitedDataError('limit');
  const { text, encoding } = decode(bytes, options?.allowWindows1252 !== false);
  if (delimiter !== undefined) {
    const result = readRecords(text, delimiter);
    if (result.error) throw result.error;
    return { delimiter, encoding, rows: result.rows };
  }

  const candidates = delimiters.map((candidate) =>
    readRecords(text, candidate),
  );
  const valid = candidates.filter((candidate) => candidate.rows !== undefined);
  const multi = valid.filter((candidate) => candidate.rows[0].length > 1);
  multi.sort((a, b) => b.rows[0].length - a.rows[0].length);
  const separatedError = candidates
    .filter((candidate) => candidate.error && candidate.separators > 0)
    .sort((a, b) => b.separators - a.separators)[0];
  const best = multi[0] ?? (separatedError ? undefined : valid[0]);
  if (!best)
    throw (
      separatedError?.error ??
      candidates[0].error ??
      new DelimitedDataError('syntax')
    );
  return { delimiter: best.delimiter, encoding, rows: best.rows };
}

const decimal = /^[+-]?(?:(?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;
const groupedComma = /^[+-]?[1-9]\d{0,2},\d{3}$/;

function parseDecimal(value: string): number | undefined {
  if (!decimal.test(value)) return undefined;
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    (Number.isInteger(number) && !Number.isSafeInteger(number))
  )
    return undefined;
  const [coefficient, exponent] = value.split(/e/i);
  const digits = coefficient.replace(/[^0-9]/g, '');
  let start = 0,
    end = digits.length;
  while (start < end && digits[start] === '0') start++;
  while (end > start && digits[end - 1] === '0') end--;
  // Equivalent decimal spellings can use different exponents. Compare
  // normalized significands and powers before trusting a subnormal result.
  if (number !== 0 && Math.abs(number) < 2 ** -1022) {
    const fraction = coefficient.split('.')[1]?.length ?? 0;
    const power = Number(exponent ?? 0) - fraction + digits.length - end;
    const [saved, scale] = Math.abs(number).toExponential().split('e');
    if (
      saved.replace('.', '') !== digits.slice(start, end) ||
      Number(scale) !== power + end - start - 1
    )
      return undefined;
  }
  if (number === 0 && start < end) return undefined;
  if (end - start > 15 && /[.e]/i.test(value)) return undefined;
  return number === 0 ? 0 : number;
}

function parseNumber(value: string, delimiter: Delimiter): number | undefined {
  if (
    value.includes(',') &&
    (delimiter === ',' || value.includes('.') || groupedComma.test(value))
  )
    return undefined;
  return parseDecimal(value.replace(',', '.'));
}

function typedValue(
  raw: string,
  type: EditableType,
  delimiter: Delimiter,
): string | number | boolean | null | undefined {
  if (raw === '') return null;
  if (type === 'string') return raw;
  const value = raw.trim();
  if (type === 'number') return parseNumber(value, delimiter);
  if (type === 'boolean' && /^(true|false)$/i.test(value))
    return value.toLowerCase() === 'true';
  if (type === 'date' && /^\d{4}-\d\d-\d\d$/.test(value)) {
    const stamp = Date.parse(value);
    if (
      Number.isFinite(stamp) &&
      new Date(stamp).toISOString().slice(0, 10) === value
    )
      return value;
  }
  return undefined;
}

/** Parse explicit edits without inferring a column type or conflating null and text. */
export function parseDatasetCellInput(
  field: Pick<Field, 'type' | 'nullable'>,
  input: string | null,
): string | number | boolean | null {
  if (field.type === 'json') throw new DelimitedDataError('value');
  if (input === null) {
    if (!field.nullable) throw new DelimitedDataError('value');
    return null;
  }
  if (field.type === 'string') return input;
  const value =
    field.type === 'number'
      ? parseDecimal(input.trim().replace(',', '.'))
      : typedValue(input, field.type, ',');
  if (value === undefined || value === null)
    throw new DelimitedDataError('value');
  return value;
}

function inferType(
  rows: string[][],
  column: number,
  delimiter: Delimiter,
): EditableType {
  let inferred: EditableType | undefined;
  const types = ['number', 'boolean', 'date'] as const;
  for (const row of rows) {
    const value = row[column];
    if (value === '') continue;
    const current =
      inferred ??
      types.find((type) => typedValue(value, type, delimiter) !== undefined);
    if (!current || typedValue(value, current, delimiter) === undefined)
      return 'string';
    inferred = current;
  }
  return inferred ?? 'string';
}

function inferSpreadsheetType(
  sheet: SpreadsheetSheet,
  firstRow: number,
  column: number,
): EditableType {
  let inferred: EditableType | undefined;
  for (let row = firstRow; row < sheet.rows.length; row++) {
    const type = sheet.types[row][column];
    if (type === null) continue;
    if (inferred && inferred !== type) return 'string';
    inferred = type;
  }
  return inferred ?? 'string';
}

export function describeTabular(
  sheet: TabularSheet,
  header: boolean,
  fallbackName: (index: number) => string,
): { fields: { name: string; type: EditableType }[]; rows: string[][] } {
  const rows = header ? sheet.rows.slice(1) : sheet.rows;
  const fields = sheet.rows[0].map((label, column) => {
    const name = (header && label.trim()) || fallbackName(column).trim();
    if (!name || name.length > maxNameLength)
      throw new DelimitedDataError('limit', header ? 1 : undefined, column + 1);
    const type =
      'worksheet' in sheet
        ? inferSpreadsheetType(sheet, header ? 1 : 0, column)
        : inferType(rows, column, sheet.delimiter);
    return { name, type };
  });
  return { fields, rows };
}

export function createTabularDataset(
  sheet: TabularSheet,
  options: {
    title: string;
    header: boolean;
    types?: readonly EditableType[];
    fallbackName: (index: number) => string;
    makeId: () => string;
  },
): Dataset {
  const title = options.title.trim();
  if (
    !title ||
    title.length > maxNameLength ||
    Array.from(title).some(
      (value) => value.charCodeAt(0) < 32 || value.charCodeAt(0) === 127,
    )
  )
    throw new DelimitedDataError('title');
  const description = describeTabular(
    sheet,
    options.header,
    options.fallbackName,
  );
  const { rows: sourceRows } = description;
  if (!sourceRows.length) throw new DelimitedDataError('empty');
  if (options.types && options.types.length !== description.fields.length)
    throw new DelimitedDataError('value');
  const delimiter = 'worksheet' in sheet ? ',' : sheet.delimiter;
  const firstRow = options.header ? 1 : 0;
  const sheetTypes = 'worksheet' in sheet ? sheet.types.slice(firstRow) : null;
  const id = options.makeId();
  const fields = description.fields.map(({ name, type }, column) => ({
    id: options.makeId(),
    name,
    type: options.types?.[column] ?? type,
    nullable: sourceRows.some((row, index) =>
      sheetTypes ? sheetTypes[index][column] === null : row[column] === '',
    ),
    extensions: {},
  }));
  const rows = sourceRows.map((row, index) =>
    Object.fromEntries(
      fields.map((field, column) => {
        const sourceType = sheetTypes?.[index][column];
        const raw = row[column];
        let value: string | number | boolean | null | undefined;
        if (sourceType && field.type === 'string') value = raw;
        else if (sourceType === 'number' && field.type === 'number')
          value = Number(raw);
        else value = typedValue(raw, field.type, delimiter);
        if (value === undefined || (sourceType && value === null))
          throw new DelimitedDataError(
            'value',
            ('delimiter' in sheet
              ? sheet.sourceRows?.[index + firstRow]
              : undefined) ?? index + firstRow + 1,
            column + 1,
          );
        return [field.id, value];
      }),
    ),
  );
  const dataset: Dataset = {
    id,
    schemaVersion: CURRENT_VERSION,
    title,
    fields,
    rows,
    source:
      'worksheet' in sheet
        ? {
            format: sheet.format,
            worksheet: sheet.worksheet,
            header: options.header,
          }
        : {
            format: delimiter === '\t' ? 'tsv' : 'csv',
            encoding: sheet.encoding,
            delimiter,
            header: options.header,
          },
    extensions: {},
  };
  if (
    new TextEncoder().encode(JSON.stringify(dataset)).byteLength >
    DEFAULT_LIMITS.jsonBytes
  )
    throw new DelimitedDataError('limit');
  return dataset;
}

export {
  createTabularDataset as createDelimitedDataset,
  describeTabular as describeDelimited,
};

// A single, standalone pipe table is normalized to an inert tabular snapshot.
// Never render Markdown, interpret HTML, or follow links while reading cells.
export function parseMarkdownTable(bytes: Uint8Array): DelimitedSheet {
  if (bytes.length > MAX_DELIMITED_BYTES) throw new DelimitedDataError('limit');
  const { text, encoding } = decode(bytes, false);
  if (encoding !== 'utf-8') throw new DelimitedDataError('encoding');
  if (/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(text.replace(/[\r\n]/g, '')))
    throw new DelimitedDataError('syntax');
  const trimSpaces = (raw: string, outer = false) => {
    let start = 0,
      end = raw.length;
    const space = (c: string) => c === ' ' || (outer && c === '\n');
    while (start < end && space(raw[start])) start++;
    while (end > start && space(raw[end - 1])) end--;
    return raw.slice(start, end);
  };
  const normalized = text.replace(/\r\n?/g, '\n');
  const first = normalized.search(/[^ \n]/);
  if (first < 0) throw new DelimitedDataError('empty');
  let offset = 0;
  for (let i = 0; i < first; i++) if (normalized[i] === '\n') offset++;
  const lines = trimSpaces(normalized, true).split('\n', maxRows + 4);
  // A single optional document heading precedes the table. It supplies
  // context for Markdown readers and stays outside the dataset.
  if (/^# \S/.test(lines[0])) {
    lines.shift();
    offset++;
    if (lines.length && !trimSpaces(lines[0])) {
      lines.shift();
      offset++;
    }
  }
  if (lines.length > maxRows + 1) throw new DelimitedDataError('limit');
  if (lines.length < 3) throw new DelimitedDataError('syntax');
  let cells = 0;
  const rows: string[][] = [];
  for (const [index, line] of lines.entries()) {
    const source = trimSpaces(line);
    const row: string[] = [];
    let field = '';
    if (!source.startsWith('|') || !source.endsWith('|'))
      throw new DelimitedDataError('syntax', index + offset + 1);
    for (let i = 1; i < source.length; i++) {
      const c = source[i];
      if (c === '|') {
        if ((index !== 1 && ++cells > maxCells) || row.length >= maxColumns)
          throw new DelimitedDataError('limit', index + offset + 1);
        row.push(trimSpaces(field));
        field = '';
      } else {
        const escape =
          c === '\\' && (source[i + 1] === '|' || source[i + 1] === '\\');
        field += escape ? source[++i] : c;
        if (field.length > maxCellLength)
          throw new DelimitedDataError(
            'limit',
            index + offset + 1,
            row.length + 1,
          );
      }
    }
    if (field || !row.length)
      throw new DelimitedDataError('syntax', index + offset + 1);
    if (index && rows[0].length !== row.length)
      throw new DelimitedDataError('columns', index + offset + 1);
    const divider = row.every((value) => /^:?-{3,}:?$/.test(value));
    if (index === 1) {
      if (!divider) throw new DelimitedDataError('syntax', index + offset + 1);
    } else {
      if (
        divider ||
        (!index &&
          (row.some((name) => !name.trim()) ||
            new Set(row.map((name) => name.trim())).size !== row.length))
      )
        throw new DelimitedDataError('syntax', index + offset + 1);
      rows.push(row);
    }
  }
  return {
    rows,
    sourceRows: rows.map((_, i) => offset + i + (i ? 2 : 1)),
    delimiter: '\t',
    encoding,
  };
}
