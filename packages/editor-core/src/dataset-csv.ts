import type { Dataset, Field, Json } from '@koxora/project';

const maxDatasetCsvBytes = 8 * 1024 * 1024;
const unsafeSpreadsheetStart = /^[\p{White_Space}\p{Cf}]*[=+@＝＋－＠\t\r\n-]/u;
const unpairedSurrogate = /\p{Surrogate}/u;

export class DatasetCsvError extends Error {
  constructor(public readonly code: 'limit' | 'invalid') {
    super(code);
  }
}

function cellText(field: Field, value: Json | undefined): string {
  if (value === null && field.nullable) return '';
  if (value === undefined || value === null)
    throw new DatasetCsvError('invalid');

  switch (field.type) {
    case 'string':
      if (typeof value === 'string') return value;
      break;
    case 'number':
      if (typeof value === 'number' && Number.isFinite(value))
        return String(value);
      break;
    case 'boolean':
      if (typeof value === 'boolean') return String(value);
      break;
    case 'date':
      if (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) {
        const stamp = Date.parse(value);
        if (
          Number.isFinite(stamp) &&
          new Date(stamp).toISOString().slice(0, 10) === value
        )
          return value;
      }
      break;
    case 'json':
      try {
        return JSON.stringify(value);
      } catch {
        throw new DatasetCsvError('invalid');
      }
  }
  throw new DatasetCsvError('invalid');
}

export function exportDatasetCsv(dataset: Dataset): Uint8Array<ArrayBuffer> {
  const { fields, rows } = dataset;
  if (
    !fields.length ||
    new Set(fields.map(({ id }) => id)).size !== fields.length
  )
    throw new DatasetCsvError('invalid');

  const encoder = new TextEncoder();
  let bytes = new Uint8Array(4096);
  let length = 0;

  function append(text: string) {
    if (text.length > maxDatasetCsvBytes - length)
      throw new DatasetCsvError('limit');
    let offset = 0;
    while (offset < text.length) {
      const { read, written } = encoder.encodeInto(
        text.slice(offset),
        bytes.subarray(length),
      );
      offset += read;
      length += written;
      if (offset === text.length) return;
      if (bytes.length === maxDatasetCsvBytes)
        throw new DatasetCsvError('limit');
      const grown = new Uint8Array(
        Math.min(bytes.length * 2, maxDatasetCsvBytes),
      );
      grown.set(bytes.subarray(0, length));
      bytes = grown;
    }
  }

  function appendCell(value: string, spreadsheetText: boolean, last: boolean) {
    if (
      typeof value !== 'string' ||
      value.includes('\0') ||
      unpairedSurrogate.test(value)
    )
      throw new DatasetCsvError('invalid');
    // CSV quotes handle record syntax. An apostrophe marks formula-like text as literal in a spreadsheet.
    const prefix =
      spreadsheetText && unsafeSpreadsheetStart.test(value) ? "'" : '';
    const closing = last ? '"\r\n' : '",';
    if (
      value.length + prefix.length + 1 + closing.length >
      maxDatasetCsvBytes - length
    )
      throw new DatasetCsvError('limit');
    append(`"${prefix}`);
    append(value.replaceAll('"', '""'));
    append(closing);
  }

  append('\uFEFF');
  fields.forEach(({ name }, index) =>
    appendCell(name, true, index === fields.length - 1),
  );
  for (const row of rows) {
    if (Object.keys(row).length !== fields.length)
      throw new DatasetCsvError('invalid');
    fields.forEach((field, index) => {
      const value = Object.hasOwn(row, field.id) ? row[field.id] : undefined;
      appendCell(
        cellText(field, value),
        field.type === 'string',
        index === fields.length - 1,
      );
    });
  }
  return bytes.slice(0, length);
}
