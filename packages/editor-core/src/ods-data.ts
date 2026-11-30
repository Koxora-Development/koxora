import { ProjectError } from '@koxora/project';
import { readZip } from '@koxora/project/zip';
import type { EditableType } from './delimited-data';
import {
  MAX_SPREADSHEET_BYTES,
  parseSpreadsheetXml,
  spreadsheetArchiveLimits,
  spreadsheetCellLimits,
  spreadsheetDecimal,
  spreadsheetNumber,
} from './spreadsheet-archive';

export const MAX_ODS_BYTES = MAX_SPREADSHEET_BYTES;
const { maxRows, maxColumns, maxCells, maxCellLength, maxTextLength } =
  spreadsheetCellLimits;
const maxDepth = spreadsheetArchiveLimits.depth;
const mimeType = 'application/vnd.oasis.opendocument.spreadsheet';
const office = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const table = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const style = 'urn:oasis:names:tc:opendocument:xmlns:style:1.0';
const text = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const calc =
  'urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0';

export interface OdsSheet {
  format: 'ods';
  worksheet: string;
  rows: string[][];
  types: (EditableType | null)[][];
}

export interface OdsWorkbook {
  worksheets: readonly { id: string; name: string }[];
  readWorksheet(id: string): OdsSheet;
}

export class OdsDataError extends Error {
  constructor(
    public readonly code: 'ods' | 'odsValue' | 'limit' | 'empty',
    public readonly row?: number,
    public readonly column?: number,
  ) {
    super(code);
  }
}

function xml(bytes: Uint8Array | undefined, name: string): Element {
  const root = parseSpreadsheetXml(bytes, name, [office]);
  if (!root) throw new OdsDataError('ods');
  return root;
}

function child(
  element: Element,
  namespace: string,
  name: string,
): Element | undefined {
  for (const candidate of element.children)
    if (candidate.namespaceURI === namespace && candidate.localName === name)
      return candidate;
  return undefined;
}

type TableStyle = { visible?: boolean; parent?: string };

function readTableStyles(
  section: Element | undefined,
  styles: Map<string, TableStyle>,
) {
  if (!section) return;
  for (const item of section.children) {
    if (
      item.namespaceURI !== style ||
      !['style', 'default-style'].includes(item.localName) ||
      item.getAttributeNS(style, 'family') !== 'table'
    )
      continue;
    const name =
      item.localName === 'default-style'
        ? ''
        : item.getAttributeNS(style, 'name');
    if (name === null) continue;
    const flag = child(item, style, 'table-properties')?.getAttributeNS(
      table,
      'display',
    );
    styles.set(name, {
      visible:
        flag === 'true' || flag === '1'
          ? true
          : flag === 'false' || flag === '0'
            ? false
            : undefined,
      parent: item.getAttributeNS(style, 'parent-style-name') ?? undefined,
    });
  }
}

function isVisible(
  sheet: Element,
  styles: ReadonlyMap<string, TableStyle>,
  visibility: Map<string, boolean>,
) {
  let name = sheet.getAttributeNS(table, 'style-name') ?? '';
  const seen = new Set<string>();
  let visible = styles.get('')?.visible ?? true;
  while (name && !seen.has(name)) {
    seen.add(name);
    const definition = styles.get(name);
    const resolved = visibility.get(name) ?? definition?.visible;
    if (resolved !== undefined) {
      visible = resolved;
      break;
    }
    name = definition?.parent ?? '';
  }
  for (const styleName of seen) visibility.set(styleName, visible);
  return visible;
}

type Position = { row: number; column?: number };
type CellValue = { value: string; type: EditableType };

function repeatCount(
  element: Element,
  namespace: string,
  attribute: string,
  { row, column }: Position,
): number {
  const raw = element.getAttributeNS(namespace, attribute);
  if (raw === null) return 1;
  const value = raw.trim();
  if (!/^\+?\d+$/.test(value) || !/[1-9]/.test(value))
    throw new OdsDataError('odsValue', row, column);
  return Math.min(Number(value), Number.MAX_SAFE_INTEGER);
}

function advance(index: number, count: number) {
  return Math.min(index + count, Number.MAX_SAFE_INTEGER);
}

function readCellText(cell: Element, position: Position): string | undefined {
  const parts: string[] = [];
  let length = 0;
  let foundParagraph = false;
  const tooLarge = () =>
    new OdsDataError('limit', position.row, position.column);

  function append(value: string) {
    length += value.length;
    if (length > maxCellLength) throw tooLarge();
    parts.push(value);
  }

  function inline(parent: Element, depth: number) {
    if (depth > maxDepth) throw tooLarge();
    for (const node of parent.childNodes) {
      if (
        node.nodeType === Node.TEXT_NODE ||
        node.nodeType === Node.CDATA_SECTION_NODE
      ) {
        append(node.nodeValue ?? '');
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const element = node as Element;
      if (element.namespaceURI !== text) continue;
      switch (element.localName) {
        case 's': {
          const count = repeatCount(element, text, 'c', position);
          if (count > maxCellLength - length) throw tooLarge();
          append(' '.repeat(count));
          break;
        }
        case 'tab':
          append('\t');
          break;
        case 'line-break':
          append('\n');
          break;
        case 'span':
        case 'a':
          inline(element, depth + 1);
          break;
      }
    }
  }

  for (const paragraph of cell.children) {
    if (paragraph.namespaceURI !== text || paragraph.localName !== 'p')
      continue;
    if (foundParagraph) append('\n');
    foundParagraph = true;
    inline(paragraph, 1);
  }
  return foundParagraph ? parts.join('') : undefined;
}

const calendarDate =
  /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?(?:Z|[+-](\d{2}):(\d{2}))?$/;
const duration =
  /^-?P(?=\d|T\d)(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?$/;

function readCalendarDate(value: string): CellValue | undefined {
  const match = calendarDate.exec(value);
  if (!match) return undefined;
  const [, day, hours, minutes, seconds, fraction, zoneHours, zoneMinutes] =
    match;
  const date = new Date(day + 'T00:00:00Z');
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== day
  )
    return undefined;
  if (hours !== undefined) {
    const hour = Number(hours);
    const minute = Number(minutes);
    const second = Number(seconds);
    if (
      hour > 24 ||
      minute > 59 ||
      second > 59 ||
      (hour === 24 && (minute || second || /[1-9]/.test(fraction ?? '')))
    )
      return undefined;
  }
  if (zoneHours !== undefined) {
    const hour = Number(zoneHours);
    const minute = Number(zoneMinutes);
    if (hour > 14 || minute > 59 || (hour === 14 && minute)) return undefined;
  }
  return { value, type: value === day ? 'date' : 'string' };
}

function readCell(cell: Element, position: Position): CellValue | undefined {
  const valueType = cell.getAttributeNS(office, 'value-type');
  const formula = cell.hasAttributeNS(table, 'formula');
  const stringValue = cell.getAttributeNS(office, 'string-value');
  const invalid = () =>
    new OdsDataError('odsValue', position.row, position.column);

  if (cell.getAttributeNS(calc, 'value-type') === 'error') {
    const value = readCellText(cell, position) || stringValue;
    return value ? { value, type: 'string' } : undefined;
  }

  switch (valueType) {
    case 'void':
      return undefined;
    case 'string':
    case null: {
      const value = stringValue ?? readCellText(cell, position);
      if (
        value !== undefined &&
        (valueType === 'string' || stringValue !== null || value)
      )
        return { value, type: 'string' };
      return valueType === 'string' && !formula
        ? { value: '', type: 'string' }
        : undefined;
    }
    case 'float':
    case 'currency':
    case 'percentage': {
      const value = cell.getAttributeNS(office, 'value')?.trim();
      if (value === undefined && formula) return undefined;
      if (
        !value ||
        (!spreadsheetDecimal.test(value) && !/^(?:-?INF|NaN)$/.test(value))
      )
        throw invalid();
      return {
        value,
        type: spreadsheetNumber(value) === undefined ? 'string' : 'number',
      };
    }
    case 'boolean': {
      const value = cell.getAttributeNS(office, 'boolean-value')?.trim();
      if (value === undefined && formula) return undefined;
      if (!value || !/^(?:true|false|0|1)$/.test(value)) throw invalid();
      return {
        value: value === 'true' || value === '1' ? 'true' : 'false',
        type: 'boolean',
      };
    }
    case 'date': {
      const value = cell.getAttributeNS(office, 'date-value')?.trim();
      if (value === undefined && formula) return undefined;
      const typed = value && readCalendarDate(value);
      if (!typed) throw invalid();
      return typed;
    }
    case 'time': {
      const value = cell.getAttributeNS(office, 'time-value')?.trim();
      if (value === undefined && formula) return undefined;
      if (!value || !duration.test(value)) throw invalid();
      return { value, type: 'string' };
    }
    default:
      throw invalid();
  }
}

const rowGroups = new Set([
  'table-header-rows',
  'table-row-group',
  'table-rows',
]);

function* sheetRows(parent: Element, depth = 0): Generator<Element> {
  if (depth > maxDepth) throw new OdsDataError('limit');
  for (const element of parent.children) {
    if (element.namespaceURI !== table) continue;
    if (element.localName === 'table-row') yield element;
    else if (rowGroups.has(element.localName))
      yield* sheetRows(element, depth + 1);
  }
}

function readWorksheet(sheet: Element, worksheet: string): OdsSheet {
  const values = new Map<number, ReadonlyMap<number, CellValue>>();
  let rowIndex = 0;
  let height = 0;
  let width = 0;
  let textLength = 0;
  for (const row of sheetRows(sheet)) {
    const firstRow = advance(rowIndex, 1);
    const rowCount = repeatCount(row, table, 'number-rows-repeated', {
      row: firstRow,
    });
    rowIndex = advance(rowIndex, rowCount);
    let columnIndex = 0;
    const cells = new Map<number, CellValue>();

    for (const cell of row.children) {
      if (
        cell.namespaceURI !== table ||
        !['table-cell', 'covered-table-cell'].includes(cell.localName)
      )
        continue;
      const firstColumn = advance(columnIndex, 1);
      const position = { row: firstRow, column: firstColumn };
      const columnCount = repeatCount(
        cell,
        table,
        'number-columns-repeated',
        position,
      );
      columnIndex = advance(columnIndex, columnCount);
      if (cell.localName === 'covered-table-cell') continue;
      const value = readCell(cell, position);
      if (!value) continue;

      height = rowIndex;
      width = Math.max(width, columnIndex);
      textLength += value.value.length * rowCount * columnCount;
      if (
        height > maxRows ||
        width > maxColumns ||
        height * width > maxCells ||
        value.value.length > maxCellLength ||
        textLength > maxTextLength
      )
        throw new OdsDataError('limit', firstRow, firstColumn);
      for (let column = firstColumn; column <= columnIndex; column++)
        cells.set(column, value);
    }

    if (cells.size)
      for (let row = firstRow; row <= rowIndex; row++) values.set(row, cells);
  }

  if (!height) throw new OdsDataError('empty');
  const rows: string[][] = [];
  const types: (EditableType | null)[][] = [];
  for (let row = 1; row <= height; row++) {
    const cells = values.get(row);
    const data: string[] = [];
    const rowTypes: (EditableType | null)[] = [];
    for (let column = 1; column <= width; column++) {
      const cell = cells?.get(column);
      data.push(cell?.value ?? '');
      rowTypes.push(cell?.type ?? null);
    }
    rows.push(data);
    types.push(rowTypes);
  }
  return { format: 'ods', worksheet, rows, types };
}

export async function openOds(bytes: Uint8Array): Promise<OdsWorkbook> {
  let files: Record<string, Uint8Array>;
  try {
    files = await readZip(bytes, spreadsheetArchiveLimits, {
      allowOdfPaths: true,
    });
  } catch (error) {
    throw new OdsDataError(
      error instanceof ProjectError && error.code === 'tooLarge'
        ? 'limit'
        : 'ods',
    );
  }
  if (
    !files.mimetype ||
    files.mimetype.length !== mimeType.length ||
    new TextDecoder().decode(files.mimetype) !== mimeType
  )
    throw new OdsDataError('ods');

  const content = xml(files['content.xml'], 'document-content');
  const body = child(content, office, 'body');
  const spreadsheet = body && child(body, office, 'spreadsheet');
  if (!spreadsheet) throw new OdsDataError('ods');

  const styles = new Map<string, TableStyle>();
  if (files['styles.xml']) {
    const source = xml(files['styles.xml'], 'document-styles');
    readTableStyles(child(source, office, 'styles'), styles);
    readTableStyles(child(source, office, 'automatic-styles'), styles);
  }
  readTableStyles(child(content, office, 'automatic-styles'), styles);

  const worksheets: { id: string; name: string }[] = [];
  const visibleSheets = new Map<string, Element>();
  const visibility = new Map<string, boolean>();
  for (const sheet of spreadsheet.children) {
    if (
      sheet.namespaceURI !== table ||
      sheet.localName !== 'table' ||
      !isVisible(sheet, styles, visibility)
    )
      continue;
    const name = sheet.getAttributeNS(table, 'name');
    if (!name?.trim()) throw new OdsDataError('ods');
    const id = String(worksheets.length);
    worksheets.push({ id, name });
    visibleSheets.set(id, sheet);
  }
  if (!worksheets.length) throw new OdsDataError('empty');

  return {
    worksheets,
    readWorksheet(id) {
      const sheet = visibleSheets.get(id);
      const name = sheet?.getAttributeNS(table, 'name');
      if (!sheet || !name) throw new OdsDataError('ods');
      return readWorksheet(sheet, name);
    },
  };
}
