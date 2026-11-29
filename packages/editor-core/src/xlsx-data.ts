import { DEFAULT_LIMITS, ProjectError } from '@koxora/project';
import { readZip } from '@koxora/project/zip';
import type { EditableType } from './delimited-data';

export const MAX_XLSX_BYTES = 2 * 1024 * 1024;

const archiveLimits = {
  ...DEFAULT_LIMITS,
  archiveBytes: MAX_XLSX_BYTES,
  expandedBytes: 16 * 1024 * 1024,
  entryBytes: 8 * 1024 * 1024,
  entries: 256,
  compressionRatio: 400,
};
const maxRows = 5_000;
const maxColumns = 128;
const maxCells = 100_000;
const maxCellLength = 16_384;
const maxTextLength = 4 * 1024 * 1024;

const packageNamespace =
  'http://schemas.openxmlformats.org/package/2006/relationships';
const spreadsheetNamespaces = [
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
];
const officeNamespaces = [
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
];

export interface XlsxSheet {
  format: 'xlsx';
  worksheet: string;
  rows: string[][];
  types: (EditableType | null)[][];
}

export interface XlsxWorkbook {
  worksheets: readonly { id: string; name: string }[];
  readWorksheet(id: string): XlsxSheet;
}

export class XlsxDataError extends Error {
  constructor(
    public readonly code: 'xlsx' | 'limit' | 'empty' | 'xlsxValue',
    public readonly row?: number,
    public readonly column?: number,
  ) {
    super(code);
  }
}

function invalid(): never {
  throw new XlsxDataError('xlsx');
}

function xml(
  bytes: Uint8Array | undefined,
  name: string,
  namespaces: readonly string[],
): Element {
  if (!bytes?.length) invalid();
  let text: string;
  try {
    const encoding =
      bytes[0] === 0xff && bytes[1] === 0xfe
        ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff
          ? 'utf-16be'
          : 'utf-8';
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    invalid();
  }
  if (/<!DOCTYPE/i.test(text)) invalid();
  const document = new DOMParser().parseFromString(text, 'application/xml');
  const root = document.documentElement;
  if (
    !root?.namespaceURI ||
    document.doctype ||
    document.getElementsByTagNameNS(
      'http://www.mozilla.org/newlayout/xml/parsererror.xml',
      'parsererror',
    ).length ||
    root.localName !== name ||
    !namespaces.includes(root.namespaceURI)
  )
    invalid();
  return root;
}

function children(element: Element, name: string): Element[] {
  return Array.from(element.children).filter(
    (child) =>
      child.localName === name && child.namespaceURI === element.namespaceURI,
  );
}

function child(element: Element, name: string): Element | undefined {
  for (const candidate of element.children)
    if (
      candidate.localName === name &&
      candidate.namespaceURI === element.namespaceURI
    )
      return candidate;
  return undefined;
}

function resolvePart(base: string, target: string): string {
  if (!/^(?:\/(?!\/))?[a-zA-Z0-9._/-]+$/.test(target)) invalid();
  const parts = target.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const part of target.replace(/^\//, '').split('/')) {
    if (part === '..') {
      if (!parts.length) invalid();
      parts.pop();
    } else if (part !== '.') {
      if (!part) invalid();
      parts.push(part);
    }
  }
  if (!parts.length) invalid();
  return parts.join('/');
}

function relationshipPath(part: string): string {
  const components = part.split('/');
  const name = components.pop();
  return [...components, '_rels', `${name}.rels`].join('/');
}

interface Relationship {
  type: string;
  target: string;
}

function readRelationships(root: Element): Map<string, Relationship> {
  const relationships = new Map<string, Relationship>();
  for (const relation of children(root, 'Relationship')) {
    const id = relation.getAttribute('Id');
    const type = relation.getAttribute('Type');
    const target = relation.getAttribute('Target');
    if (!id || !type || !target || relationships.has(id)) invalid();
    const mode = relation.getAttribute('TargetMode');
    relationships.set(id, {
      type,
      target: !mode || mode === 'Internal' ? target : '',
    });
  }
  return relationships;
}

function isOfficeRelationship(relationship: Relationship, type: string) {
  return officeNamespaces.some(
    (namespace) => relationship.type === `${namespace}/${type}`,
  );
}

function relatedPart(
  relationships: Map<string, Relationship>,
  type: string,
  base: string,
): string | undefined {
  const matches = [...relationships.values()].filter((relationship) =>
    isOfficeRelationship(relationship, type),
  );
  if (matches.length > 1 || (matches.length && !matches[0].target)) invalid();
  return matches[0] && resolvePart(base, matches[0].target);
}

function decodeCellText(value: string): string {
  return value.replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function readSheetText(element: Element): string {
  const parts: string[] = [];
  for (const node of element.children) {
    if (node.namespaceURI !== element.namespaceURI) continue;
    const text =
      node.localName === 't'
        ? node
        : node.localName === 'r'
          ? child(node, 't')
          : undefined;
    if (text?.textContent) parts.push(decodeCellText(text.textContent));
  }
  return parts.join('');
}

function dateStyles(root: Element): boolean[] {
  const styles = child(root, 'cellXfs');
  if (!styles) return [];
  const custom = child(root, 'numFmts');
  const dateFormats = new Set(['14', '15', '16', '17', '22']);
  for (const format of custom ? children(custom, 'numFmt') : []) {
    const id = format.getAttribute('numFmtId');
    const code = format.getAttribute('formatCode');
    if (!id || !code) continue;
    const tokens = code
      .replace(/"[^"]*"|\[[^\]]*\]|[\\_*]./g, '')
      .toLowerCase();
    if (/[dy]/.test(tokens) && /^[ymdhsap0#?@/\-\s.:;,]+$/.test(tokens))
      dateFormats.add(id);
  }
  return children(styles, 'xf').map((style) =>
    dateFormats.has(style.getAttribute('numFmtId') ?? ''),
  );
}

const msPerDay = 86_400_000;
const epoch1900 = Date.UTC(1899, 11, 31);
const epoch1904 = Date.UTC(1904, 0, 1);

function serialDate(serial: number, date1904: boolean): string | undefined {
  // Excel accepts the nonexistent 1900-02-29. Keep that day's serial intact.
  if (
    serial < 0 ||
    serial >= 2_958_466 ||
    (!date1904 && Math.floor(serial) === 60)
  )
    return undefined;
  const days = serial - (!date1904 && serial > 60 ? 1 : 0);
  const time = new Date(
    (date1904 ? epoch1904 : epoch1900) + Math.round(days * msPerDay),
  ).toISOString();
  if (time.length !== 24) return undefined;
  return Number.isInteger(serial) ? time.slice(0, 10) : time.slice(0, -1);
}

type CellValue = { value: string; type: EditableType };
type SharedString = (index: number) => string | undefined;
const numericValue = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
function integer(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

function cellValue(
  cell: Element,
  readShared: SharedString,
  formattedAsDate: readonly boolean[],
  date1904: boolean,
  row: number,
  column: number,
): CellValue | undefined {
  const type = cell.getAttribute('t') ?? 'n';
  const record = child(cell, 'v');
  const raw = record?.textContent ?? '';
  if (type === 'inlineStr') {
    const inline = child(cell, 'is');
    if (!inline) return undefined;
    return { value: readSheetText(inline), type: 'string' };
  }
  if (type === 'str' && record)
    return { value: decodeCellText(raw), type: 'string' };
  if (!raw) return undefined;
  const value = raw.trim();
  if (type === 's') {
    const index = integer(value);
    const shared = index === undefined ? undefined : readShared(index);
    if (shared === undefined) throw new XlsxDataError('xlsxValue', row, column);
    return { value: shared, type: 'string' };
  }
  if (type === 'e') return { value: decodeCellText(raw), type: 'string' };
  if (type === 'b' && /^(?:[01]|true|false)$/.test(value))
    return {
      value: value === '1' || value === 'true' ? 'true' : 'false',
      type: 'boolean',
    };
  if (type === 'd') {
    const isoDate = value.slice(0, 10);
    const date = new Date(`${isoDate}T00:00:00Z`);
    if (
      dateOnly.test(isoDate) &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().startsWith(`${isoDate}T`)
    ) {
      if (value.length === 10) return { value, type: 'date' };
      if (value[10] === 'T' && Number.isFinite(Date.parse(value)))
        return { value, type: 'string' };
    }
  }
  if (type === 'n' && numericValue.test(value)) {
    const number = Number(value);
    if (
      Number.isFinite(number) &&
      (!Number.isInteger(number) || Number.isSafeInteger(number)) &&
      (number !== 0 || !/[1-9]/.test(value.split(/e/i, 1)[0]))
    ) {
      const style = integer(cell.getAttribute('s') ?? '0');
      if (style !== undefined && formattedAsDate[style]) {
        const date = serialDate(number, date1904);
        if (date)
          return { value: date, type: dateOnly.test(date) ? 'date' : 'string' };
      }
      return { value, type: 'number' };
    }
    // Preserve source spelling when a native dataset number cannot represent the value.
    return { value, type: 'string' };
  }
  throw new XlsxDataError('xlsxValue', row, column);
}

function cellAddress(address: string): { column: number; row: number } {
  const match = /^([A-Z]{1,3})([1-9]\d*)$/i.exec(address);
  const row = match && integer(match[2]);
  if (!match || !row) invalid();
  let column = 0;
  for (const letter of match[1].toUpperCase())
    column = column * 26 + letter.charCodeAt(0) - 64;
  return { column, row };
}

function readRows(
  root: Element,
  worksheet: string,
  readShared: SharedString,
  formattedAsDate: readonly boolean[],
  date1904: boolean,
): XlsxSheet {
  const sheetData = child(root, 'sheetData');
  if (!sheetData) invalid();
  const values = new Map<number, Map<number, CellValue>>();
  let rowIndex = 0;
  let width = 0;
  let height = 0;
  let textLength = 0;
  for (const row of children(sheetData, 'row')) {
    const cells = children(row, 'c');
    const number = row.getAttribute('r');
    const firstAddress = cells[0]?.getAttribute('r');
    const nextRow =
      number === null
        ? (firstAddress && cellAddress(firstAddress).row) || rowIndex + 1
        : integer(number);
    if (nextRow === undefined || nextRow <= rowIndex) invalid();
    rowIndex = nextRow;
    let column = 0;
    const rowValues = new Map<number, CellValue>();
    for (const cell of cells) {
      const address = cell.getAttribute('r');
      const position = address === null ? null : cellAddress(address);
      if (position && (position.row !== rowIndex || position.column <= column))
        invalid();
      column = position?.column ?? column + 1;
      const value = cellValue(
        cell,
        readShared,
        formattedAsDate,
        date1904,
        rowIndex,
        column,
      );
      if (!value) continue;
      textLength += value.value.length;
      width = Math.max(width, column);
      height = rowIndex;
      if (
        height > maxRows ||
        width > maxColumns ||
        height * width > maxCells ||
        value.value.length > maxCellLength ||
        textLength > maxTextLength
      )
        throw new XlsxDataError('limit', rowIndex, column);
      rowValues.set(column, value);
    }
    if (rowValues.size) values.set(rowIndex, rowValues);
  }
  if (!width) throw new XlsxDataError('empty');
  const rows: string[][] = [];
  const types: (EditableType | null)[][] = [];
  for (let row = 1; row <= height; row++) {
    const valuesAtRow = values.get(row);
    rows.push(
      Array.from(
        { length: width },
        (_, column) => valuesAtRow?.get(column + 1)?.value ?? '',
      ),
    );
    types.push(
      Array.from(
        { length: width },
        (_, column) => valuesAtRow?.get(column + 1)?.type ?? null,
      ),
    );
  }
  return { format: 'xlsx', worksheet, rows, types };
}

export async function openXlsx(bytes: Uint8Array): Promise<XlsxWorkbook> {
  let files: Record<string, Uint8Array>;
  try {
    files = await readZip(bytes, archiveLimits, { allowOpcPaths: true });
  } catch (error) {
    throw new XlsxDataError(
      error instanceof ProjectError && error.code === 'tooLarge'
        ? 'limit'
        : 'xlsx',
    );
  }
  if (!files['[Content_Types].xml']) invalid();
  const parts = new Map(
    Object.entries(files).map(([path, bytes]) => [path.toLowerCase(), bytes]),
  );
  const part = (path: string) => parts.get(path.toLowerCase());
  const root = readRelationships(
    xml(part('_rels/.rels'), 'Relationships', [packageNamespace]),
  );
  const path = relatedPart(root, 'officeDocument', '');
  if (!path) invalid();
  const workbook = xml(part(path), 'workbook', spreadsheetNamespaces);
  const relationships = readRelationships(
    xml(part(relationshipPath(path)), 'Relationships', [packageNamespace]),
  );
  const sheets = child(workbook, 'sheets');
  if (!sheets) invalid();

  const worksheetEntries = new Map<string, { name: string; path: string }>();
  for (const sheet of children(sheets, 'sheet')) {
    const state = sheet.getAttribute('state');
    if (state === 'hidden' || state === 'veryHidden') continue;
    const name = sheet.getAttribute('name');
    const id = officeNamespaces
      .map((namespace) => sheet.getAttributeNS(namespace, 'id'))
      .find((value): value is string => !!value);
    const definition = id && relationships.get(id);
    if (!id || !name?.trim() || !definition || worksheetEntries.has(id))
      invalid();
    if (!isOfficeRelationship(definition, 'worksheet')) continue;
    const target = resolvePart(path, definition.target);
    if (!part(target)) invalid();
    worksheetEntries.set(id, { name, path: target });
  }
  if (!worksheetEntries.size) throw new XlsxDataError('empty');

  const properties = child(workbook, 'workbookPr');
  const date1904 = ['true', '1'].includes(
    properties?.getAttribute('date1904') ?? '',
  );
  const stringsPath = relatedPart(relationships, 'sharedStrings', path);
  const stylesPath = relatedPart(relationships, 'styles', path);
  const shared = stringsPath
    ? children(xml(part(stringsPath), 'sst', spreadsheetNamespaces), 'si')
    : [];
  const decoded = new Map<number, string>();
  function readShared(index: number) {
    if (!shared[index]) return undefined;
    const existing = decoded.get(index);
    if (existing !== undefined) return existing;
    const value = readSheetText(shared[index]);
    if (value.length <= maxCellLength) decoded.set(index, value);
    return value;
  }
  const formattedAsDate = stylesPath
    ? dateStyles(xml(part(stylesPath), 'styleSheet', spreadsheetNamespaces))
    : [];

  return {
    worksheets: Array.from(worksheetEntries, ([id, { name }]) => ({
      id,
      name,
    })),
    readWorksheet(id) {
      const item = worksheetEntries.get(id);
      if (!item) invalid();
      return readRows(
        xml(part(item.path), 'worksheet', spreadsheetNamespaces),
        item.name,
        readShared,
        formattedAsDate,
        date1904,
      );
    },
  };
}
