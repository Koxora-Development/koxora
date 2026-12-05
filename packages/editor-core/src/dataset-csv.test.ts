import type { Dataset, Field } from '@koxora/project';
import { describe, expect, it } from 'vitest';
import { DatasetCsvError, exportDatasetCsv } from './dataset-csv';
import { parseDelimited } from './delimited-data';

const textField = {
  id: 'text',
  name: 'Text',
  type: 'string',
  nullable: false,
  extensions: {},
} satisfies Field;

function dataset(
  rows: Dataset['rows'],
  fields: Field[] = [textField],
): Dataset {
  return {
    id: 'data',
    schemaVersion: '1.0.0',
    title: 'Orders',
    fields,
    rows,
    source: {},
    extensions: {},
  };
}

describe('dataset CSV export', () => {
  it('writes UTF-8 with a BOM, escaping data and preserving field and row order', () => {
    const input = dataset(
      [
        {
          json: { label: 'Grün', items: [2, false, null] },
          date: '2024-02-29',
          flag: true,
          count: -42.125,
          text: 'März, "Nord"\r\n🙂',
        },
        {
          count: null,
          text: '0012',
          flag: false,
          date: null,
          json: '=literal',
        },
      ],
      [
        { ...textField, name: 'Label, "DE"' },
        {
          ...textField,
          id: 'count',
          name: 'Count',
          type: 'number',
          nullable: true,
        },
        { ...textField, id: 'flag', name: 'Flag', type: 'boolean' },
        {
          ...textField,
          id: 'date',
          name: 'Date',
          type: 'date',
          nullable: true,
        },
        { ...textField, id: 'json', name: 'JSON', type: 'json' },
      ],
    );

    const bytes = exportDatasetCsv(input);
    expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toBe(
      '"Label, ""DE""","Count","Flag","Date","JSON"\r\n' +
        '"März, ""Nord""\r\n🙂","-42.125","true","2024-02-29","{""label"":""Grün"",""items"":[2,false,null]}"\r\n' +
        '"0012","","false","","""=literal"""\r\n',
    );
    expect(parseDelimited(bytes, ',').rows[1]).toEqual([
      'März, "Nord"\r\n🙂',
      '-42.125',
      'true',
      '2024-02-29',
      '{"label":"Grün","items":[2,false,null]}',
    ]);
  });

  it('guards spreadsheet formulas in text and headers while preserving ordinary text', () => {
    const risky = [
      '=1+2',
      '+1',
      '-12',
      '@total',
      '\ttext',
      '\rtext',
      '\ntext',
      ' \u200b＝1',
      ' ＋1',
      '－1',
      '＠total',
      '\u00a0=1',
    ];
    const ordinary = ['  spaced', 'has\n=1 inside', '"field",=1'];
    const input = dataset(
      [...risky, ...ordinary].map((text) => ({ text })),
      [{ ...textField, name: ' @header' }],
    );

    expect(parseDelimited(exportDatasetCsv(input), ',').rows).toEqual([
      ["' @header"],
      ...risky.map((text) => [`'${text}`]),
      ...ordinary.map((text) => [text]),
    ]);
  });

  it('checks the byte limit including BOM, UTF-8 and escaped quotes', () => {
    const limit = 8 * 1024 * 1024;
    const fields = [{ ...textField, name: 'T' }];
    const exact = 'ä'.repeat((limit - 12) / 2);
    expect(exportDatasetCsv(dataset([{ text: exact }], fields))).toHaveLength(
      limit,
    );
    expect(() =>
      exportDatasetCsv(dataset([{ text: `${exact}x` }], fields)),
    ).toThrow(expect.objectContaining({ code: 'limit' }));
    expect(() =>
      exportDatasetCsv(
        dataset([{ text: `${'x'.repeat(limit - 13)}"` }], fields),
      ),
    ).toThrow(expect.objectContaining({ code: 'limit' }));
  });

  it('rejects invalid text and rows without emitting partial exports', () => {
    const invalid = [
      dataset([{ text: 'before\0after' }]),
      dataset([{ text: '\ud800' }]),
      dataset([{ missing: 'value' }]),
      dataset([{ text: null }]),
      dataset([{ text: Infinity }], [{ ...textField, type: 'number' }]),
      dataset([{ text: '2025-02-29' }], [{ ...textField, type: 'date' }]),
      dataset([], [{ ...textField, name: '\0' }]),
    ];

    for (const input of invalid) {
      const exportInput = () => exportDatasetCsv(input);
      expect(exportInput).toThrow(DatasetCsvError);
      expect(exportInput).toThrow(expect.objectContaining({ code: 'invalid' }));
    }
  });
});
