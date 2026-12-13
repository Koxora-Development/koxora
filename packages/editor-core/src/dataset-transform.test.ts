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
  createDerivedDataset,
  DATASET_AGGREGATE_KEY,
  DatasetTransformError,
  datasetFilterOperators,
  describeDatasetTransform,
  type DatasetTransformRecipe,
} from './dataset-transform';
import { canRefreshDataset } from './dataset-refresh';

const makeId = () => crypto.randomUUID();
const options = { title: 'Result', aggregateName: 'Summary', makeId };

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
