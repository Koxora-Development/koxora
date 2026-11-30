import { DEFAULT_LIMITS } from '@koxora/project';

export const MAX_SPREADSHEET_BYTES = 2 * 1024 * 1024;

export const spreadsheetArchiveLimits = {
  ...DEFAULT_LIMITS,
  archiveBytes: MAX_SPREADSHEET_BYTES,
  expandedBytes: 16 * 1024 * 1024,
  entryBytes: 8 * 1024 * 1024,
  entries: 256,
  compressionRatio: 400,
};

export const spreadsheetCellLimits = {
  maxRows: 5_000,
  maxColumns: 128,
  maxCells: 100_000,
  maxCellLength: 16_384,
  maxTextLength: 4 * 1024 * 1024,
};

/** Parse inert XML in the browser, disallowing DTDs before the parser sees the input. */
export function parseSpreadsheetXml(
  bytes: Uint8Array | undefined,
  name: string,
  namespaces: readonly string[],
): Element | undefined {
  if (!bytes?.length) return undefined;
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
    return undefined;
  }
  if (/<!DOCTYPE/i.test(text)) return undefined;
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
    return undefined;
  return root;
}

export const spreadsheetDecimal =
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Retain numbers as text when conversion would lose an integer or underflow to zero. */
export function spreadsheetNumber(value: string): number | undefined {
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    (Number.isInteger(number) && !Number.isSafeInteger(number)) ||
    (number === 0 && /[1-9]/.test(value.split(/e/i, 1)[0]))
  )
    return undefined;
  return number;
}
