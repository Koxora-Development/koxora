import { it, expect } from 'vitest';
import {
  describeTabular,
  parseMarkdownTable,
  MAX_DELIMITED_BYTES,
} from './delimited-data';

const parse = (text: string) =>
  parseMarkdownTable(new TextEncoder().encode(text));
it('reads a single Markdown table as a TSV snapshot without interpreting cell text', () => {
  const rows = parse(
    '\ufeff| Room | Ping |\r\n|:---|---:|\r\n| Lab \\| East | 4 |\r\n| ![x](https://example.org) | |\r\n',
  );
  expect(rows).toEqual({
    sourceRows: [1, 3, 4],
    delimiter: '\t',
    encoding: 'utf-8',
    rows: [
      ['Room', 'Ping'],
      ['Lab | East', '4'],
      ['![x](https://example.org)', ''],
    ],
  });
});
it('rejects ragged, ambiguous and truncated tables and invalid UTF-8 before import', () => {
  const table = '|Station|Value|\n|---|---|\n';
  for (const text of [
    table,
    table + '|A|',
    table + '|A|3\\|',
    table + '|A|2|\n' + table + '|B|5|',
    table + '|A|3|\nextra',
    table + '|A|\t|',
    '|A|\n|xx|\n|B|',
    '||\n|---|\n|A|',
  ])
    expect(() => parse(text)).toThrow();
  expect(() => parseMarkdownTable(new Uint8Array([0xff]))).toThrow('encoding');
  expect(() =>
    parseMarkdownTable(new Uint8Array(MAX_DELIMITED_BYTES + 1)),
  ).toThrow('limit');
  expect(() => parse(table + '|A|' + 'x'.repeat(16385) + '|')).toThrow('limit');
  expect(() => parse(table + '|a|1|\n'.repeat(5001))).toThrow('limit');
});
it('rejects direction overrides and control characters before trimming, preserving nonbreaking spaces', () => {
  const header = '|Name|\n|---|\n';
  for (const c of ['\u202e', '\u2067', '\u2028', '\u2029', '\t', '\f', '\v'])
    expect(() => parse(header + '|A|' + c)).toThrow('syntax');
  expect(parse(header + '| \u00a0 |').rows[1]).toEqual(['\u00a0']);
});
it('protects header identity, file line numbers and the existing cell limit', () => {
  expect(() => parse('| x | x |\n|---|---|\n|1|2|')).toThrow('syntax');
  expect(parse('\n\n| N |\n|---|\n| bad |').sourceRows).toEqual([3, 5]);
  const header =
    '|' + Array.from({ length: 20 }, (_, i) => 'n' + i + '|').join('') + '\n';
  const full =
    header +
    '|' +
    '---|'.repeat(20) +
    '\n' +
    ('|' + '1|'.repeat(20) + '\n').repeat(4999);
  expect(parse(full).rows).toHaveLength(5000);
});
it('preserves decimals that would round to the same subnormal sample as text', () => {
  const input = parse('|micron|\n|---|\n|3e-324|\n|5e-324|\n|7e-324|');
  expect(describeTabular(input, true, () => '').fields[0].type).toBe('string');
});
it('recognizes equivalent forms of tiny decimal values', () => {
  const sheet = parse(
    '|mm|\n|---|\n|1.0e-320|\n|1e-0320|\n|10e-321|\n|1e-320|',
  );
  expect(describeTabular(sheet, true, () => '').fields[0].type).toBe('number');
});

it('accepts a single optional document title and excludes it from rows', () => {
  const sheet = parse('# Lab response times\n\n|Name|\n|---|\n|example|');
  expect(sheet.rows).toEqual([['Name'], ['example']]);
  expect(sheet.sourceRows).toEqual([3, 5]);
  expect(() => parse('# Input\n# Second\n|N|\n|---|\n|1|')).toThrow('syntax');
});
