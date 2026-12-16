import { describe, expect, it } from 'vitest';
import {
  createProject,
  CURRENT_VERSION,
  exportProject,
  importProject,
  synchronizeIndexes,
  type Dataset,
  type Field,
  type Json,
} from '@koxora/project';
import {
  MAX_DATASET_EXPRESSION_TOKENS,
  type DatasetExpressionOperator,
} from './dataset-transform-expression';
import {
  createDerivedDataset,
  DATASET_AGGREGATE_KEY,
  DATASET_CALCULATED_KEY,
  DatasetTransformError,
  datasetCalculations,
  datasetFilterOperators,
  describeDatasetTransform,
  MAX_DATASET_TRANSFORM_COLUMNS,
  type DatasetArithmeticOperator,
  type DatasetCalculatedColumn,
  type DatasetTransformRecipe,
} from './dataset-transform';
import { canRefreshDataset } from './dataset-refresh';

const makeId = () => crypto.randomUUID();
const options = { title: 'Result', aggregateName: 'Summary', makeId };
type Calculation = NonNullable<DatasetTransformRecipe['calculation']>;

function dataset(
  columns: readonly (readonly [string, Field['type']])[],
  values: readonly (readonly Json[])[],
): Dataset {
  const fields: Field[] = columns.map(([name, type], index) => ({
    id: makeId(),
    name,
    type,
    nullable: values.some((row) => row[index] === null),
    extensions: {},
  }));
  return {
    id: makeId(),
    schemaVersion: CURRENT_VERSION,
    title: 'Orders',
    fields,
    rows: values.map((row) =>
      Object.fromEntries(fields.map((field, index) => [field.id, row[index]])),
    ),
    source: { format: 'json' },
    extensions: {},
  };
}

describe('dataset transforms', () => {
  it('distinguishes missing and empty cells and applies typed filters', () => {
    const source = dataset(
      [
        ['City', 'string'],
        ['Amount', 'number'],
        ['Paid', 'boolean'],
        ['Date', 'date'],
      ],
      [
        ['', 3, true, '2026-01-01'],
        [null, 3.5, false, '2026-01-02'],
        ['München', 8, false, '2026-01-03'],
        ['MÜNCHEN', null, true, null],
      ],
    );
    const [city, amount, paid, date] = source.fields;
    const filter = (recipe: NonNullable<DatasetTransformRecipe['filter']>) =>
      describeDatasetTransform(source, { filter: recipe }, '').rows.map(
        (row) => row[0],
      );

    expect(filter({ fieldId: city.id, operator: 'missing' })).toEqual([null]);
    expect(filter({ fieldId: city.id, operator: 'present' })).toEqual([
      '',
      'München',
      'MÜNCHEN',
    ]);
    expect(filter({ fieldId: city.id, operator: 'equals', value: '' })).toEqual(
      [''],
    );
    expect(
      filter({ fieldId: city.id, operator: 'notEquals', value: '' }),
    ).toEqual(['München', 'MÜNCHEN']);
    expect(
      filter({ fieldId: city.id, operator: 'equals', value: 'München' }),
    ).toEqual(['München']);
    expect(
      filter({ fieldId: city.id, operator: 'contains', value: 'ÜNC' }),
    ).toEqual(['München', 'MÜNCHEN']);
    expect(
      filter({ fieldId: amount.id, operator: 'atLeast', value: '3,5' }),
    ).toEqual([null, 'München']);
    expect(
      filter({ fieldId: paid.id, operator: 'equals', value: 'False' }),
    ).toEqual([null, 'München']);
    expect(
      filter({ fieldId: date.id, operator: 'less', value: '2026-01-03' }),
    ).toEqual(['', null]);
    expect(() =>
      filter({ fieldId: date.id, operator: 'less', value: '2026-02-29' }),
    ).toThrow(new DatasetTransformError('value'));
    expect(() =>
      filter({ fieldId: amount.id, operator: 'contains', value: '3' }),
    ).toThrow(new DatasetTransformError('recipe'));
    expect(() => filter({ fieldId: amount.id, operator: 'greater' })).toThrow(
      new DatasetTransformError('value'),
    );
  });

  it('orders comparable columns predictably with stable ties and nulls last', () => {
    const source = dataset(
      [
        ['Order', 'string'],
        ['Amount', 'number'],
        ['Paid', 'boolean'],
        ['Date', 'date'],
      ],
      [
        ['tie-first', 2, true, '2026-01-02'],
        ['missing-first', null, false, null],
        ['higher', 10, true, '2026-01-01'],
        ['tie-second', 2, false, '2026-11-01'],
        ['missing-second', null, null, null],
      ],
    );
    const sort = (index: number, direction: 'asc' | 'desc') =>
      describeDatasetTransform(
        source,
        { sort: { column: source.fields[index].id, direction } },
        '',
      ).rows.map((row) => row[0]);

    expect(sort(1, 'asc')).toEqual([
      'tie-first',
      'tie-second',
      'higher',
      'missing-first',
      'missing-second',
    ]);
    expect(sort(1, 'desc')).toEqual([
      'higher',
      'tie-first',
      'tie-second',
      'missing-first',
      'missing-second',
    ]);
    expect(sort(2, 'asc')).toEqual([
      'missing-first',
      'tie-second',
      'tie-first',
      'higher',
      'missing-second',
    ]);
    expect(sort(3, 'asc')).toEqual([
      'higher',
      'tie-first',
      'tie-second',
      'missing-first',
      'missing-second',
    ]);
    const text = dataset([['Name', 'string']], [['ä'], ['Z'], ['a']]);
    expect(
      describeDatasetTransform(
        text,
        { sort: { column: text.fields[0].id, direction: 'asc' } },
        '',
      ).rows,
    ).toEqual([['Z'], ['a'], ['ä']]);
  });

  it('groups the filtered rows and sorts the results with missing values handled by operation', () => {
    const source = dataset(
      [
        ['City', 'string'],
        ['Amount', 'number'],
        ['Include', 'boolean'],
      ],
      [
        ['Köln', 6, true],
        ['Köln', null, true],
        ['Köln', 12, true],
        ['', 4, true],
        [null, 2, true],
        [null, 100, false],
        ['Berlin', null, true],
        ['Berlin', null, true],
      ],
    );
    const [city, amount, include] = source.fields;
    const group = (
      operation: NonNullable<DatasetTransformRecipe['group']>['operation'],
    ) =>
      describeDatasetTransform(
        source,
        {
          filter: { fieldId: include.id, operator: 'equals', value: 'true' },
          group: { fieldId: city.id, operation, valueFieldId: amount.id },
          sort: { column: DATASET_AGGREGATE_KEY, direction: 'desc' },
        },
        'Value',
      );

    expect(group('count')).toEqual({
      columns: [
        { key: city.id, name: 'City', type: 'string', nullable: true },
        {
          key: DATASET_AGGREGATE_KEY,
          name: 'Value',
          type: 'number',
          nullable: false,
        },
      ],
      rows: [
        ['Köln', 3],
        ['Berlin', 2],
        ['', 1],
        [null, 1],
      ],
      matchedRows: 7,
    });
    expect(group('sum').rows).toEqual([
      ['Köln', 18],
      ['', 4],
      [null, 2],
      ['Berlin', null],
    ]);
    expect(group('mean').rows).toEqual([
      ['Köln', 9],
      ['', 4],
      [null, 2],
      ['Berlin', null],
    ]);
    expect(group('sum').columns[1].nullable).toBe(true);
  });

  it('keeps safe integer sums exact, handles means and rejects unsafe results', () => {
    const max = Number.MAX_SAFE_INTEGER;
    const aggregate = (values: number[], operation: 'sum' | 'mean') => {
      const source = dataset(
        [
          ['Group', 'string'],
          ['Amount', 'number'],
        ],
        values.map((value) => ['', value]),
      );
      return describeDatasetTransform(
        source,
        {
          group: {
            fieldId: source.fields[0].id,
            operation,
            valueFieldId: source.fields[1].id,
          },
        },
        'Value',
      ).rows[0][1];
    };
    expect(aggregate([max, 2, -max], 'sum')).toBe(2);
    expect(aggregate([max, 0.5, -max], 'sum')).toBe(0.5);
    expect(aggregate([max, max], 'mean')).toBe(max);
    expect(aggregate([-3, -2], 'mean')).toBe(-2.5);
    expect(aggregate([Number.MIN_VALUE], 'mean')).toBe(Number.MIN_VALUE);
    expect(() => aggregate([Number.MIN_VALUE, 0], 'mean')).toThrow(
      new DatasetTransformError('number'),
    );
    expect(() => aggregate([max, 2], 'sum')).toThrow(
      new DatasetTransformError('number'),
    );
    expect(() => aggregate([-max, -2], 'sum')).toThrow(
      new DatasetTransformError('number'),
    );
  });

  it('preserves JSON cells in independent snapshots with a replayable recipe', async () => {
    const details = { line: ['first'] };
    const source = dataset(
      [
        ['Name', 'string'],
        ['Metadata', 'json'],
      ],
      [
        ['B', details],
        ['A', null],
      ],
    );
    const [name, metadata] = source.fields;
    const recipe: DatasetTransformRecipe = {
      sort: { column: name.id, direction: 'asc' },
    };
    const before = structuredClone(source);
    const result = createDerivedDataset(source, recipe, {
      ...options,
      title: ' Sorted ',
    });

    expect(result.id).not.toBe(source.id);
    expect(result.title).toBe('Sorted');
    expect(result.fields.map(({ id }) => id)).not.toEqual(
      source.fields.map(({ id }) => id),
    );
    expect(
      result.fields.map(({ name, type, nullable }) => ({
        name,
        type,
        nullable,
      })),
    ).toEqual([
      { name: 'Name', type: 'string', nullable: false },
      { name: 'Metadata', type: 'json', nullable: true },
    ]);
    expect(
      result.rows.map((row) => result.fields.map(({ id }) => row[id])),
    ).toEqual([
      ['A', null],
      ['B', details],
    ]);
    expect(result.rows[1][result.fields[1].id]).not.toBe(details);
    expect(source).toEqual(before);
    expect(result.source).toEqual({
      format: 'derived',
      version: 1,
      sourceDatasetId: source.id,
      sourceTitle: source.title,
      recipe,
      sourceFields: [{ id: name.id, name: name.name, type: name.type }],
    });
    expect(canRefreshDataset(result)).toBe(false);
    expect(datasetFilterOperators(metadata.type)).toEqual([]);
    expect(() =>
      describeDatasetTransform(
        source,
        { sort: { column: metadata.id, direction: 'asc' } },
        '',
      ),
    ).toThrow(new DatasetTransformError('recipe'));
    expect(() =>
      describeDatasetTransform(
        source,
        { group: { fieldId: metadata.id, operation: 'count' } },
        'Summary',
      ),
    ).toThrow(new DatasetTransformError('recipe'));

    const project = createProject(
      'Example',
      makeId,
      '2026-12-13T08:00:00.000Z',
    );
    const independent = synchronizeIndexes({ ...project, datasets: [result] });
    const imported = await importProject(await exportProject(independent));
    expect(imported.datasets).toEqual([result]);
    expect(
      describeDatasetTransform(
        source,
        imported.datasets[0].source.recipe as DatasetTransformRecipe,
        '',
      ).rows,
    ).toEqual([
      ['A', null],
      ['B', details],
    ]);
  });

  it('validates recipes, empty results, names and transformation limits', () => {
    const source = dataset([['Name', 'string']], [['Item']]);
    const [name] = source.fields;
    expect(() =>
      describeDatasetTransform(
        source,
        { sort: { column: 'missing', direction: 'asc' } },
        '',
      ),
    ).toThrow(new DatasetTransformError('recipe'));
    expect(() =>
      describeDatasetTransform(
        source,
        { group: { fieldId: name.id, operation: 'mean' } },
        'Value',
      ),
    ).toThrow(new DatasetTransformError('recipe'));
    expect(() =>
      createDerivedDataset(source, {}, { ...options, title: ' ' }),
    ).toThrow(new DatasetTransformError('title'));
    const filter = {
      fieldId: name.id,
      operator: 'equals',
      value: 'none',
    } as const;
    expect(describeDatasetTransform(source, { filter }, '').rows).toEqual([]);
    expect(() => createDerivedDataset(source, { filter }, options)).toThrow(
      new DatasetTransformError('empty'),
    );
    expect(() =>
      describeDatasetTransform(
        {
          ...source,
          rows: Array.from({ length: 5_001 }, () => source.rows[0]),
        },
        {},
        '',
      ),
    ).toThrow(new DatasetTransformError('limit'));
    const columns = Array.from({ length: 101 }, () => name);
    expect(() =>
      describeDatasetTransform(
        {
          ...source,
          fields: columns,
          rows: Array.from({ length: 1_000 }, () => source.rows[0]),
        },
        {},
        '',
      ),
    ).toThrow(new DatasetTransformError('limit'));
    expect(() =>
      describeDatasetTransform(
        { ...source, fields: Array.from({ length: 129 }, () => name) },
        {},
        '',
      ),
    ).toThrow(new DatasetTransformError('limit'));
  });
});

describe('dataset calculated columns', () => {
  it('uses numeric columns or locale-friendly constants in all four operations', () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Quantity', 'number'],
      ],
      [
        [6, 2],
        [12, 4],
      ],
    );
    const [amount, quantity] = source.fields;
    const calculate = (
      operator: DatasetArithmeticOperator,
      right: Calculation['right'],
    ) =>
      describeDatasetTransform(
        source,
        {
          calculation: {
            name: ' Summe € ',
            fieldId: amount.id,
            operator,
            right,
          },
        },
        '',
      );
    const column = { kind: 'field', fieldId: quantity.id } as const;
    const constant = { kind: 'constant', value: ' 1,5 ' } as const;

    expect(calculate('add', column)).toEqual({
      columns: [
        { key: amount.id, name: 'Amount', type: 'number', nullable: false },
        { key: quantity.id, name: 'Quantity', type: 'number', nullable: false },
        {
          key: DATASET_CALCULATED_KEY,
          name: 'Summe €',
          type: 'number',
          nullable: false,
        },
      ],
      rows: [
        [6, 2, 8],
        [12, 4, 16],
      ],
      matchedRows: 2,
    });
    expect(calculate('subtract', column).rows).toEqual([
      [6, 2, 4],
      [12, 4, 8],
    ]);
    expect(calculate('multiply', constant).rows).toEqual([
      [6, 2, 9],
      [12, 4, 18],
    ]);
    expect(calculate('divide', constant).rows).toEqual([
      [6, 2, 4],
      [12, 4, 8],
    ]);
  });

  it('distinguishes missing operands from zero divisors and normalizes negative zero', () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Divisor', 'number'],
      ],
      [
        [8, 0],
        [20, 4],
        [null, 0],
        [10, null],
        [2, -0],
        [0, -2],
      ],
    );
    const calculation = {
      name: 'Quotient',
      fieldId: source.fields[0].id,
      operator: 'divide',
      right: { kind: 'field', fieldId: source.fields[1].id },
    } as const;
    const preview = describeDatasetTransform(
      source,
      {
        calculation,
        sort: { column: DATASET_CALCULATED_KEY, direction: 'asc' },
      },
      '',
    );
    expect(preview.rows.map((row) => row[2])).toEqual([
      0,
      5,
      null,
      null,
      null,
      null,
    ]);
    expect(preview.rows[0][2]).toBe(0);
    expect(preview.columns[2].nullable).toBe(true);
    expect(preview.zeroDivisions).toBe(2);
    const filtered = describeDatasetTransform(
      source,
      {
        calculation,
        filter: { fieldId: DATASET_CALCULATED_KEY, operator: 'present' },
      },
      '',
    );
    expect(filtered.rows.map((row) => row[2])).toEqual([5, 0]);
    expect(filtered.zeroDivisions).toBe(2);
    const divideByZero = describeDatasetTransform(
      source,
      {
        calculation: {
          ...calculation,
          right: { kind: 'constant', value: '0' },
        },
      },
      '',
    );
    expect(divideByZero.rows.every((row) => row[2] === null)).toBe(true);
    expect(divideByZero.zeroDivisions).toBe(5);
  });

  it('filters calculated values before grouping and sorts both totals and calculated group keys', () => {
    const source = dataset(
      [
        ['Region', 'string'],
        ['Quantity', 'number'],
        ['Price', 'number'],
      ],
      [
        ['A', 3, 5],
        ['A', 4, 5],
        ['A', 1, 5],
        ['B', 5, 5],
        ['B', 3, 5],
        ['C', null, 2],
      ],
    );
    const [region, quantity, price] = source.fields;
    const recipe = {
      calculation: {
        name: 'Line total',
        fieldId: quantity.id,
        operator: 'multiply',
        right: { kind: 'field', fieldId: price.id },
      },
      filter: {
        fieldId: DATASET_CALCULATED_KEY,
        operator: 'atLeast',
        value: '10',
      },
    } as const;
    const totals = describeDatasetTransform(
      source,
      {
        ...recipe,
        group: {
          fieldId: region.id,
          operation: 'sum',
          valueFieldId: DATASET_CALCULATED_KEY,
        },
        sort: { column: DATASET_AGGREGATE_KEY, direction: 'desc' },
      },
      'Total',
    );
    expect(totals.rows).toEqual([
      ['B', 40],
      ['A', 35],
    ]);
    expect(totals.matchedRows).toBe(4);
    const groups = describeDatasetTransform(
      source,
      {
        ...recipe,
        group: { fieldId: DATASET_CALCULATED_KEY, operation: 'count' },
        sort: { column: DATASET_CALCULATED_KEY, direction: 'desc' },
      },
      'Count',
    );
    expect(groups.rows).toEqual([
      [25, 1],
      [20, 1],
      [15, 2],
    ]);
  });

  it('validates names, constants and operand types before creating a preview', () => {
    const source = dataset(
      [
        ['Value', 'number'],
        ['Text', 'string'],
      ],
      [[3, '4']],
    );
    const [value, text] = source.fields;
    const calculation = {
      name: 'Result',
      fieldId: value.id,
      operator: 'add',
      right: { kind: 'constant', value: '1' },
    } as const;
    const preview = (overrides: Partial<Calculation>) =>
      describeDatasetTransform(
        source,
        { calculation: { ...calculation, ...overrides } },
        '',
      );

    for (const name of ['', ' \t ', 'a\u0000b', 'X'.repeat(4_097)])
      expect(() => preview({ name })).toThrow(
        new DatasetTransformError('calculationName'),
      );
    for (const value of ['', 'true', '1e-999', '9007199254740992'])
      expect(() => preview({ right: { kind: 'constant', value } })).toThrow(
        new DatasetTransformError('constantValue'),
      );
    expect(() =>
      preview({ right: { kind: 'constant', value: '1'.repeat(16_385) } }),
    ).toThrow(new DatasetTransformError('limit'));
    for (const fieldId of [text.id, DATASET_CALCULATED_KEY]) {
      expect(() => preview({ fieldId })).toThrow(
        new DatasetTransformError('recipe'),
      );
      expect(() => preview({ right: { kind: 'field', fieldId } })).toThrow(
        new DatasetTransformError('recipe'),
      );
    }
  });

  it.each([
    ['add', Number.MAX_SAFE_INTEGER, 1],
    ['divide', 1, Number.MIN_VALUE],
    ['divide', Number.MIN_VALUE, 2],
    ['multiply', Number.MIN_VALUE, 0.5],
  ] as const)(
    'rejects unsupported numeric results for %s (%s, %s)',
    (operator, left, right) => {
      const source = dataset(
        [
          ['Left', 'number'],
          ['Right', 'number'],
        ],
        [[left, right]],
      );
      expect(() =>
        describeDatasetTransform(
          source,
          {
            calculation: {
              name: 'Result',
              fieldId: source.fields[0].id,
              operator,
              right: { kind: 'field', fieldId: source.fields[1].id },
            },
          },
          '',
        ),
      ).toThrow(new DatasetTransformError('number'));
    },
  );

  it('applies the same dimension limits to the working dataset including its calculated column', () => {
    const columns = (count: number) =>
      Array.from(
        { length: count },
        (_, index) => [`Column ${index}`, 'number'] as const,
      );
    const wide = dataset(columns(128), []);
    const dense = dataset(columns(20), [Array.from({ length: 20 }, () => 1)]);
    dense.rows = Array.from({ length: 5_000 }, () => dense.rows[0]);
    expect(describeDatasetTransform(wide, {}, '').columns).toHaveLength(128);
    expect(describeDatasetTransform(dense, {}, '').matchedRows).toBe(5_000);
    for (const source of [wide, dense]) {
      expect(() =>
        describeDatasetTransform(
          source,
          {
            calculation: {
              name: 'Result',
              fieldId: source.fields[0].id,
              operator: 'add',
              right: { kind: 'constant', value: '1' },
            },
          },
          '',
        ),
      ).toThrow(new DatasetTransformError('limit'));
    }
  });

  it('stores the calculated column and a replayable recipe without changing the source', async () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Details', 'json'],
      ],
      [
        [2, { line: ['first'] }],
        [null, null],
      ],
    );
    const calculation = {
      name: ' New € ',
      fieldId: source.fields[0].id,
      operator: 'add',
      right: { kind: 'constant', value: '2,5' },
    } satisfies Calculation;
    const recipe = { calculation };
    const before = structuredClone(source);
    const result = createDerivedDataset(source, recipe, options);
    expect(source).toEqual(before);
    expect(calculation.name).toBe(' New € ');
    expect(result.id).not.toBe(source.id);
    const [amount, details, calculated] = result.fields;
    expect(calculated).toEqual({
      id: expect.any(String),
      name: 'New €',
      type: 'number',
      nullable: true,
      extensions: {},
    });
    expect(
      new Set([...source.fields, ...result.fields].map(({ id }) => id)).size,
    ).toBe(5);
    expect(result.rows.map((row) => row[calculated.id])).toEqual([4.5, null]);
    const originalDetails = source.rows[0][source.fields[1].id];
    expect(result.rows[0][details.id]).toEqual(originalDetails);
    expect(result.rows[0][details.id]).not.toBe(originalDetails);
    expect(result.source.recipe).toEqual({
      calculation: { ...calculation, name: 'New €' },
    });
    expect(result.source.version).toBe(1);
    calculation.right.value = '10';
    const project = createProject(
      'Example',
      makeId,
      '2026-12-13T08:00:00.000Z',
    );
    const saved = synchronizeIndexes({
      ...project,
      datasets: [source, result],
    });
    const imported = await importProject(await exportProject(saved));
    expect(imported.datasets).toEqual([source, result]);
    const recorded = imported.datasets[1].source
      .recipe as DatasetTransformRecipe;
    expect(
      describeDatasetTransform(imported.datasets[0], recorded, '').rows,
    ).toEqual(
      result.rows.map((row) => [
        row[amount.id],
        row[details.id],
        row[calculated.id],
      ]),
    );
  });
});

describe('ordered dataset calculations', () => {
  const field = (fieldId: string) => ({ kind: 'field', fieldId }) as const;
  const constant = (value: string) => ({ kind: 'constant', value }) as const;

  it('evaluates columns in list order before filtering, grouping and sorting', () => {
    const source = dataset(
      [
        ['Price', 'number'],
        ['Quantity', 'number'],
      ],
      [
        [6, 2],
        [12, 4],
        [null, 1],
      ],
    );
    const [price, quantity] = source.fields;
    const total = {
      key: 'calculated:8',
      name: 'Total',
      operator: 'multiply',
      left: field(price.id),
      right: field(quantity.id),
    } as const;
    const balance = {
      key: 'calculated:1',
      name: 'Balance',
      operator: 'subtract',
      left: constant('50'),
      right: field(total.key),
    } as const;
    const fee = {
      key: 'calculated:128',
      name: 'Fee',
      operator: 'add',
      left: constant('1,5'),
      right: constant('1'),
    } as const;
    const remaining = {
      key: 'calculated:9',
      name: 'Remaining',
      operator: 'subtract',
      left: field(balance.key),
      right: field(fee.key),
    } as const;
    const recipe = {
      calculations: [total, balance, fee, remaining],
      sort: { column: remaining.key, direction: 'asc' },
    } as const;
    const original = structuredClone(source);
    const sorted = describeDatasetTransform(source, recipe, '');
    expect(sorted.columns.map(({ key }) => key)).toEqual([
      price.id,
      quantity.id,
      total.key,
      balance.key,
      fee.key,
      remaining.key,
    ]);
    expect(sorted.rows).toEqual([
      [12, 4, 48, 2, 2.5, -0.5],
      [6, 2, 12, 38, 2.5, 35.5],
      [null, 1, null, null, 2.5, null],
    ]);
    const grouped = describeDatasetTransform(
      source,
      {
        calculations: recipe.calculations,
        filter: { fieldId: balance.key, operator: 'present' },
        group: {
          fieldId: fee.key,
          operation: 'sum',
          valueFieldId: remaining.key,
        },
      },
      'Value',
    );
    expect(grouped.rows).toEqual([[2.5, 35]]);
    expect(grouped.matchedRows).toBe(2);
    expect(source).toEqual(original);
  });

  it('counts source rows with a zero divisor once even if multiple columns are affected', () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Divisor', 'number'],
      ],
      [
        [8, 0],
        [0, 0],
        [null, 0],
        [20, 4],
      ],
    );
    const quotient = {
      key: DATASET_CALCULATED_KEY,
      name: 'Quotient',
      operator: 'divide',
      left: field(source.fields[0].id),
      right: field(source.fields[1].id),
    } as const;
    const second = {
      ...quotient,
      key: 'calculated:2',
      name: 'Second quotient',
    };
    const original = describeDatasetTransform(
      source,
      { calculations: [quotient, second] },
      '',
    );
    expect(original.zeroDivisions).toBe(2);
    expect(original.rows.map((row) => row.slice(2))).toEqual([
      [null, null],
      [null, null],
      [null, null],
      [5, 5],
    ]);
    const filtered = describeDatasetTransform(
      source,
      {
        calculations: [quotient, second],
        filter: { fieldId: second.key, operator: 'present' },
      },
      '',
    );
    expect(filtered.zeroDivisions).toBe(2);
    expect(filtered.matchedRows).toBe(1);
  });

  it('rejects invalid keys, collisions, forward or self references, and mixed recipe versions', () => {
    const source = dataset(
      [
        ['Value', 'number'],
        ['Text', 'string'],
      ],
      [[3, '4']],
    );
    const legacy = {
      name: 'Previous',
      fieldId: source.fields[0].id,
      operator: 'add',
      right: constant('1'),
    } as const;
    expect(datasetCalculations({ calculation: legacy })).toEqual([
      {
        key: DATASET_CALCULATED_KEY,
        name: legacy.name,
        operator: legacy.operator,
        left: field(legacy.fieldId),
        right: legacy.right,
      },
    ]);
    const first = {
      key: 'calculated:5',
      name: 'First',
      operator: 'add',
      left: field(legacy.fieldId),
      right: constant('1'),
    } as const;
    const dependent = {
      ...first,
      key: 'calculated:1',
      name: 'Dependent',
      left: field(first.key),
    } as const;
    const mixed = { calculation: legacy, calculations: [first] };
    const valid = { calculations: [first, dependent] };
    expect(describeDatasetTransform(source, valid, '').rows).toEqual([
      [3, '4', 4, 5],
    ]);

    for (const recipe of [
      mixed,
      { ...mixed, calculations: [] },
      { calculations: [first, first] },
      { calculations: [dependent, first] },
      { calculations: [{ ...first, right: field(first.key) }] },
      { calculations: [{ ...first, right: field(source.fields[1].id) }] },
    ])
      expect(() => describeDatasetTransform(source, recipe, '')).toThrow(
        new DatasetTransformError('recipe'),
      );
    for (const key of [
      'calculated:0',
      'calculated:01',
      'calculated:129',
      'calculated:5\n',
      source.fields[0].id,
    ])
      expect(() =>
        describeDatasetTransform(
          source,
          {
            calculations: [{ ...first, key }],
          },
          '',
        ),
      ).toThrow(new DatasetTransformError('recipe'));
    const colliding = {
      ...source,
      fields: [{ ...source.fields[0], id: first.key }],
      rows: [],
    };
    expect(() => describeDatasetTransform(colliding, valid, '')).toThrow(
      new DatasetTransformError('recipe'),
    );
  });

  it('checks the full calculated list against the working dimension limits', () => {
    const columns = (count: number) =>
      Array.from(
        { length: count },
        (_, index) => [`Column ${index}`, 'number'] as const,
      );
    const wide = dataset(columns(MAX_DATASET_TRANSFORM_COLUMNS - 1), []);
    const dense = dataset(columns(19), [Array.from({ length: 19 }, () => 1)]);
    dense.rows = Array.from({ length: 5_000 }, () => dense.rows[0]);
    const first = {
      key: 'calculated:1',
      name: 'First',
      operator: 'add',
      left: constant('1'),
      right: constant('2'),
    } as const;
    const second = { ...first, key: 'calculated:2', name: 'Second' };
    for (const source of [wide, dense]) {
      expect(
        describeDatasetTransform(source, { calculations: [first] }, '').columns,
      ).toHaveLength(source.fields.length + 1);
      expect(() =>
        describeDatasetTransform(source, { calculations: [first, second] }, ''),
      ).toThrow(new DatasetTransformError('limit'));
    }
  });

  it('preserves ordered version 2 recipe metadata and snapshots across archives', async () => {
    const source = dataset([['Value', 'number']], [[10], [4]]);
    const calculations = [
      {
        key: DATASET_CALCULATED_KEY,
        name: ' First ',
        operator: 'add',
        left: field(source.fields[0].id),
        right: constant('0,5'),
      },
      {
        key: 'calculated:2',
        name: 'Second',
        operator: 'divide',
        left: field(DATASET_CALCULATED_KEY),
        right: constant('2'),
      },
    ] satisfies DatasetCalculatedColumn[];
    const sort = { column: calculations[1].key, direction: 'asc' } as const;
    const result = createDerivedDataset(
      source,
      { calculations, sort },
      options,
    );
    expect(result.source).toEqual({
      format: 'derived',
      version: 2,
      sourceDatasetId: source.id,
      sourceTitle: source.title,
      recipe: {
        calculations: [{ ...calculations[0], name: 'First' }, calculations[1]],
        sort,
      },
      sourceFields: [
        { id: source.fields[0].id, name: 'Value', type: 'number' },
      ],
    });
    const empty = createDerivedDataset(source, { calculations: [] }, options);
    expect(empty.source.version).toBe(1);
    expect(empty.source.recipe).toEqual({});
    const [first, second] = calculations;
    first.right = constant('10');
    second.name = 'Changed';
    const project = createProject(
      'Example',
      makeId,
      '2026-12-13T08:00:00.000Z',
    );
    const saved = synchronizeIndexes({
      ...project,
      datasets: [source, result],
    });
    const imported = await importProject(await exportProject(saved));
    expect(imported.datasets).toEqual([source, result]);
    const recorded = imported.datasets[1].source
      .recipe as DatasetTransformRecipe;
    const replay = describeDatasetTransform(imported.datasets[0], recorded, '');
    expect(replay.columns.map(({ name }) => name)).toEqual([
      'Value',
      'First',
      'Second',
    ]);
    expect(replay.rows).toEqual([
      [4, 4.5, 2.25],
      [10, 10.5, 5.25],
    ]);
    expect(replay.rows).toEqual(
      result.rows.map((row) => result.fields.map(({ id }) => row[id])),
    );
  });
});

describe('dataset expressions', () => {
  const field = (fieldId: string) => ({ kind: 'field', fieldId }) as const;
  const constant = (value: string) => ({ kind: 'constant', value }) as const;
  const operator = (value: DatasetExpressionOperator) =>
    ({ kind: 'operator', operator: value }) as const;

  it('evaluates a compound expression before dependent columns and sorting', () => {
    const source = dataset(
      [
        ['Quantity', 'number'],
        ['Price', 'number'],
        ['Discount', 'number'],
      ],
      [
        [2, 8, 0.25],
        [3, 5, 0.5],
        [4, 8, null],
      ],
    );
    const [quantity, price, discount] = source.fields;
    const total = {
      key: 'calculated:1',
      name: 'Total',
      expression: [
        field(quantity.id),
        field(price.id),
        operator('multiply'),
        constant('1'),
        field(discount.id),
        operator('subtract'),
        operator('multiply'),
      ],
    };
    const due = {
      key: 'calculated:2',
      name: 'Due',
      expression: [field(total.key), constant('0,5'), operator('add')],
    };
    const result = describeDatasetTransform(
      source,
      {
        calculations: [total, due],
        sort: { column: due.key, direction: 'asc' },
      },
      '',
    );
    expect(result.rows).toEqual([
      [3, 5, 0.5, 7.5, 8],
      [2, 8, 0.25, 12, 12.5],
      [4, 8, null, null, null],
    ]);
    expect(result.columns.slice(-2).map(({ nullable }) => nullable)).toEqual([
      true,
      true,
    ]);
  });

  it('counts multiple zero divisors once per row and keeps missing values and positive zero', () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Divisor', 'number'],
      ],
      [
        [6, 0],
        [null, 0],
        [0, 2],
        [6, 2],
      ],
    );
    const division = [
      field(source.fields[0].id),
      field(source.fields[1].id),
      operator('divide'),
    ];
    const result = describeDatasetTransform(
      source,
      {
        calculations: [
          {
            key: 'calculated:1',
            name: 'Difference',
            expression: [
              ...division,
              ...division,
              operator('add'),
              operator('negate'),
            ],
          },
        ],
      },
      '',
    );
    expect(result.zeroDivisions).toBe(1);
    expect(result.rows.map((row) => row.at(-1))).toEqual([null, null, 0, -6]);
  });

  it('rejects malformed, oversized, out-of-range and unavailable expression inputs', () => {
    const source = dataset(
      [
        ['Value', 'number'],
        ['Text', 'string'],
      ],
      [[1, '2']],
    );
    const name = 'Formula';
    const key = 'calculated:1';
    const cases = [
      { expression: [], error: 'expressionSyntax' },
      {
        expression: [constant('1'), operator('multiply')],
        error: 'expressionSyntax',
      },
      { expression: [constant('1'), constant('2')], error: 'expressionSyntax' },
      { expression: [field('calculated:2')], error: 'expressionColumn' },
      { expression: [field(key)], error: 'expressionColumn' },
      { expression: [field(source.fields[1].id)], error: 'expressionColumn' },
      { expression: [constant('Infinity')], error: 'constantValue' },
      {
        expression: [
          constant('9007199254740991'),
          constant('1'),
          operator('add'),
        ],
        error: 'number',
      },
      {
        expression: [
          constant('1e-300'),
          constant('1e-300'),
          operator('multiply'),
        ],
        error: 'number',
      },
      {
        expression: Array.from(
          { length: MAX_DATASET_EXPRESSION_TOKENS + 1 },
          () => constant('1'),
        ),
        error: 'expressionLimit',
      },
    ] as const;
    for (const { expression, error } of cases) {
      expect(() =>
        describeDatasetTransform(
          source,
          { calculations: [{ key, name, expression }] },
          '',
        ),
      ).toThrow(new DatasetTransformError(error));
    }
  });

  it('bounds total expression work within the ordinary row and column limits', () => {
    const source = dataset([['Value', 'number']], [[1]]);
    source.rows = Array.from({ length: 5_000 }, () => source.rows[0]);
    const expression = [
      constant('1'),
      ...Array.from(
        { length: Math.floor((MAX_DATASET_EXPRESSION_TOKENS - 1) / 2) },
        () => [constant('1'), operator('add')],
      ).flat(),
    ];
    const first = { key: 'calculated:1', name: 'First', expression };
    const second = { key: 'calculated:2', name: 'Second', expression };
    expect(() =>
      describeDatasetTransform(source, { calculations: [first, second] }, ''),
    ).toThrow(new DatasetTransformError('expressionLimit'));
  });

  it('stores mixed calculations as a replayable version 3 snapshot', async () => {
    const source = dataset([['Value', 'number']], [[10]]);
    const first = {
      key: 'calculated:1',
      name: 'First',
      operator: 'add',
      left: field(source.fields[0].id),
      right: constant('1'),
    } as const;
    const expression = [
      field(first.key),
      constant('0,5'),
      operator('multiply'),
    ];
    const second = { key: 'calculated:2', name: ' Second ', expression };
    const result = createDerivedDataset(
      source,
      { calculations: [first, second] },
      options,
    );
    expect(result.source.version).toBe(3);
    expression[0] = field(source.fields[0].id);
    expect(result.source.recipe).toEqual({
      calculations: [
        first,
        {
          key: second.key,
          name: 'Second',
          expression: [field(first.key), constant('0,5'), operator('multiply')],
        },
      ],
    });
    const project = createProject(
      'Example',
      makeId,
      '2026-12-13T08:00:00.000Z',
    );
    const saved = synchronizeIndexes({
      ...project,
      datasets: [source, result],
    });
    const imported = await importProject(await exportProject(saved));
    const recipe = imported.datasets[1].source.recipe as DatasetTransformRecipe;
    expect(
      describeDatasetTransform(imported.datasets[0], recipe, '').rows,
    ).toEqual([[10, 11, 5.5]]);
  });
});
