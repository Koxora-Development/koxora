import { describe, expect, it } from 'vitest';
import {
  createProject,
  DEFAULT_LIMITS,
  exportProject,
  importProject,
  parseJson,
  synchronizeIndexes,
} from '@koxora/project';
import {
  createJsonDataset,
  JsonDataError,
  MAX_JSON_DATA_BYTES,
  openJsonData,
} from './json-data';

const encode = (text: string) => new TextEncoder().encode(text);
const json = (value: unknown) => encode(JSON.stringify(value));
const makeId = () => crypto.randomUUID();

describe('JSON data import', () => {
  it('finds root and nested record arrays with escaped table paths', () => {
    expect(openJsonData(json([{ id: 1 }])).tables).toEqual([{ path: '' }]);
    const source = openJsonData(
      json({
        'payload/result': { 'line~items': [{ id: 1 }] },
        summaries: [{ id: 2 }],
        ignored: [{ id: 1 }, ['non-record']],
      }),
    );
    expect(source.tables).toEqual([
      { path: '/payload~1result/line~0items' },
      { path: '/summaries' },
    ]);
    expect(source.readTable('/payload~1result/line~0items').rows).toEqual([
      [1],
    ]);
    expect(() => source.readTable('/ignored')).toThrow(
      new JsonDataError('jsonSelection'),
    );
  });

  it('keeps object fields distinct and preserves typed cells, empty strings and missing values', () => {
    const table = openJsonData(
      json([
        {
          code: '0007',
          date: '2026-12-13',
          customer: { city: 'Köln', active: false },
          'customer.city': 'literal',
          'x/~': [0, { item: true }],
          amount: 0,
          mixed: false,
          note: '',
          missing: null,
        },
        { code: '0011', customer: { city: 'Bern' }, mixed: 'false' },
      ]),
    ).readTable('');

    expect(table.fields).toEqual([
      { path: '/code', name: 'code', type: 'string', nullable: false },
      { path: '/date', name: 'date', type: 'string', nullable: true },
      {
        path: '/customer/city',
        name: 'customer.city',
        type: 'string',
        nullable: false,
      },
      {
        path: '/customer/active',
        name: 'customer.active',
        type: 'boolean',
        nullable: true,
      },
      {
        path: '/customer.city',
        name: '"customer.city"',
        type: 'string',
        nullable: true,
      },
      { path: '/x~1~0', name: '"x/~"', type: 'json', nullable: true },
      { path: '/amount', name: 'amount', type: 'number', nullable: true },
      { path: '/mixed', name: 'mixed', type: 'json', nullable: false },
      { path: '/note', name: 'note', type: 'string', nullable: true },
      { path: '/missing', name: 'missing', type: 'string', nullable: true },
    ]);
    expect(table.rows).toEqual([
      [
        '0007',
        '2026-12-13',
        'Köln',
        false,
        'literal',
        [0, { item: true }],
        0,
        false,
        '',
        null,
      ],
      ['0011', null, 'Bern', null, null, null, null, 'false', null, null],
    ]);
  });

  it('saves only included columns and round trips the typed snapshot without the source file', async () => {
    const table = openJsonData(
      json({
        orders: [
          {
            code: '0001',
            mixed: { amount: [1] },
            amount: 24.5,
            ignored: 'detail',
          },
          { code: '0002', mixed: false, amount: -2 },
        ],
      }),
    ).readTable('/orders');
    const dataset = createJsonDataset(table, {
      title: ' Orders ',
      include: ['/mixed/amount', '/amount', '/code'],
      makeId,
    });
    expect(dataset.title).toBe('Orders');
    expect(dataset.source).toEqual({ format: 'json', path: '/orders' });
    expect(dataset.fields.map(({ name }) => name)).toEqual([
      'code',
      'mixed.amount',
      'amount',
    ]);
    expect(
      dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id])),
    ).toEqual([
      ['0001', [1], 24.5],
      ['0002', null, -2],
    ]);
    const project = createProject(
      'Example',
      makeId,
      '2026-12-13T08:00:00.000Z',
    );
    const snapshot = synchronizeIndexes({ ...project, datasets: [dataset] });
    expect(
      (await importProject(await exportProject(snapshot))).datasets,
    ).toEqual([dataset]);
    expect(() =>
      createJsonDataset(table, { title: 'Orders', include: [], makeId }),
    ).toThrow(new JsonDataError('jsonSelection'));
    expect(() =>
      createJsonDataset(table, {
        title: 'Orders',
        include: ['/wrong'],
        makeId,
      }),
    ).toThrow(new JsonDataError('jsonSelection'));
  });

  it('rejects invalid UTF-8, malformed, unsafe and unsuitable JSON', () => {
    expect(() => openJsonData(Uint8Array.from([0xff]))).toThrow(
      new JsonDataError('encoding'),
    );
    for (const invalid of [
      '[{"a":}]',
      '[{"a":1,"\\u0061":2}]',
      '[{"__proto__":1}]',
    ])
      expect(() => openJsonData(encode(invalid))).toThrow(
        new JsonDataError('jsonSyntax'),
      );
    expect(() => openJsonData(json({ values: [[1, 2]] }))).toThrow(
      new JsonDataError('jsonShape'),
    );
    expect(() => openJsonData(json([]))).toThrow(new JsonDataError('empty'));
    expect(() => openJsonData(json([{}])).readTable('')).toThrow(
      new JsonDataError('empty'),
    );
  });

  it('rejects rounded numeric imports while preserving exact decimal values and archive behavior', () => {
    for (const raw of [
      '9007199254740993',
      '1e-400',
      '0.10000000000000001',
      '1e500',
    ])
      expect(() => openJsonData(encode(`[{"n":${raw}}]`))).toThrow(
        new JsonDataError('jsonNumber'),
      );
    const table = openJsonData(
      encode('[{"n":-1.6500e-3,"label":"1e-400"},{"n":9007199254740991}]'),
    ).readTable('');
    expect(table.rows).toEqual([
      [-0.00165, '1e-400'],
      [9007199254740991, null],
    ]);
    expect(parseJson(encode('0.10000000000000001'), '$', DEFAULT_LIMITS)).toBe(
      0.1,
    );
  });

  it('rejects text cells that cannot round trip through CSV and bounds the stored row depth', () => {
    for (const text of ['\0', '\ud800'])
      expect(() => openJsonData(json([{ text }])).readTable('')).toThrow(
        new JsonDataError('jsonText'),
      );
    expect(
      openJsonData(json([{ text: '日本 🌱' }])).readTable('').rows,
    ).toEqual([['日本 🌱']]);
    const nested =
      '['.repeat(DEFAULT_LIMITS.depth - 2) +
      '1' +
      ']'.repeat(DEFAULT_LIMITS.depth - 2);
    expect(() => openJsonData(encode(`[{"detail":${nested}}]`))).toThrow(
      new JsonDataError('limit'),
    );
  });

  it('enforces input, row, column, cell and table-choice bounds', () => {
    const read = (value: unknown) => openJsonData(json(value)).readTable('');
    expect(() => openJsonData(new Uint8Array(MAX_JSON_DATA_BYTES + 1))).toThrow(
      new JsonDataError('limit'),
    );
    expect(() =>
      read(Array.from({ length: 5_001 }, () => ({ a: true }))),
    ).toThrow(new JsonDataError('limit'));
    expect(() => read([{ a: ['x'.repeat(16_384)] }])).toThrow(
      new JsonDataError('limit'),
    );
    const wide = (width: number) =>
      Object.fromEntries(
        Array.from({ length: width }, (_, index) => [`col${index}`, index]),
      );
    expect(() => read([wide(129)])).toThrow(new JsonDataError('limit'));
    const sparse = [...Array.from({ length: 1_000 }, () => ({})), wide(100)];
    expect(() => read(sparse)).toThrow(new JsonDataError('limit'));
    const manyTables = Object.fromEntries(
      Array.from({ length: 129 }, (_, index) => [`t${index}`, [{ id: index }]]),
    );
    expect(() => openJsonData(json(manyTables))).toThrow(
      new JsonDataError('limit'),
    );
  });
});

describe('line-delimited JSON', () => {
  const read = (text: string) =>
    openJsonData(encode(text), 'lines').readTable('');
  it('uses the same typed columns for LF, CRLF and missing properties', () => {
    expect(
      read('{"city":"Köln","info":{"a":1}}\r\n \t\n{"city":"Porto","ok":true}')
        .rows,
    ).toEqual([
      ['Köln', 1, null],
      ['Porto', null, true],
    ]);
  });
  it('rejects the entire input on unsafe, malformed or excessive rows', () => {
    for (const [text, code] of [
      ['{"a":1}\n[]', 'jsonShape'],
      ['{"a":1}\n{"b":', 'jsonSyntax'],
      ['{"a":9007199254740993}', 'jsonNumber'],
      [' \n\t', 'empty'],
      ['{"a":1}\n'.repeat(5001), 'limit'],
      [
        JSON.stringify({ a: Array(50).fill(1) })
          .concat('\n')
          .repeat(4000),
        'limit',
      ],
    ] as const)
      expect(() => read(text)).toThrow(new JsonDataError(code));
  });
});
