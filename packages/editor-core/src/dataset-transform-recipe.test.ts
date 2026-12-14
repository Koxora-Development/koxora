import { describe, expect, it } from 'vitest';
import {
  createProject,
  CURRENT_VERSION,
  exportProject,
  importProject,
  synchronizeIndexes,
  type Dataset,
  type Json,
} from '@koxora/project';
import {
  createDerivedDataset,
  DATASET_AGGREGATE_KEY,
  DATASET_CALCULATED_KEY,
  describeDatasetTransform,
  MAX_DATASET_TRANSFORM_COLUMNS,
  type DatasetTransformRecipe,
} from './dataset-transform';
import { readDatasetTransformRecipe } from './dataset-transform-recipe';

const makeId = () => crypto.randomUUID();
const fieldId = makeId();
const source: Dataset = {
  id: makeId(),
  schemaVersion: CURRENT_VERSION,
  title: 'Source rows',
  fields: [
    {
      id: fieldId,
      name: 'Amount',
      type: 'number',
      nullable: false,
      extensions: {},
    },
  ],
  rows: [{ [fieldId]: 3 }],
  source: { format: 'csv' },
  extensions: {},
};
const options = { title: 'Derived rows', aggregateName: 'Count', makeId };
const legacyColumn = {
  name: 'Total',
  fieldId,
  operator: 'multiply',
  right: { kind: 'constant', value: '2,5' },
} as const;
const calculation = {
  key: DATASET_CALCULATED_KEY,
  name: 'Total',
  operator: 'multiply',
  left: { kind: 'field', fieldId },
  right: { kind: 'constant', value: '2,5' },
} as const;
const dependentCalculation = {
  key: 'calculated:128',
  name: 'Adjusted total',
  operator: 'subtract',
  left: { kind: 'field', fieldId: DATASET_CALCULATED_KEY },
  right: { kind: 'constant', value: '0,5' },
} as const;

function savedRecipe(version: Json, recipe: Json): Dataset {
  return {
    ...source,
    id: makeId(),
    source: { format: 'derived', version, sourceDatasetId: source.id, recipe },
  };
}

async function reopenDerived(recipe: DatasetTransformRecipe) {
  const project = createProject('Book', makeId, '2026-12-13T08:00:00.000Z');
  const derived = createDerivedDataset(source, recipe, options);
  const archived = synchronizeIndexes({
    ...project,
    datasets: [source, derived],
  });
  return (await importProject(await exportProject(archived))).datasets[1];
}

describe('saved dataset transformation recipes', () => {
  it('replays filter and sort recipes archived before calculated columns', async () => {
    const recipe = {
      filter: { fieldId, operator: 'atLeast', value: '2' },
      sort: { column: fieldId, direction: 'desc' },
    } as const;
    const dataset = await reopenDerived(recipe);
    expect(dataset.source.version).toBe(1);
    expect(readDatasetTransformRecipe(dataset)).toEqual({
      sourceDatasetId: source.id,
      recipe,
    });
  });

  it('reopens a version-one archive with one legacy calculated column', async () => {
    const recipe = {
      calculation: legacyColumn,
      filter: { fieldId: DATASET_CALCULATED_KEY, operator: 'present' },
      sort: { column: DATASET_CALCULATED_KEY, direction: 'asc' },
    } as const;
    const dataset = await reopenDerived(recipe);
    const decoded = readDatasetTransformRecipe(dataset);
    expect(dataset.source.version).toBe(1);
    expect(decoded).toEqual({ sourceDatasetId: source.id, recipe });
    expect(describeDatasetTransform(source, decoded!.recipe, '').rows).toEqual([
      [3, 7.5],
    ]);
  });

  it('reopens a version-two archive and copies its ordered recipe', async () => {
    const recipe = {
      calculations: [calculation, dependentCalculation],
      filter: {
        fieldId: dependentCalculation.key,
        operator: 'atLeast',
        value: '7',
      },
      group: { fieldId: dependentCalculation.key, operation: 'count' },
      sort: { column: DATASET_AGGREGATE_KEY, direction: 'desc' },
    } as const;
    const dataset = await reopenDerived(recipe);
    const decoded = readDatasetTransformRecipe(dataset);
    expect(dataset.source.version).toBe(2);
    expect(decoded).toEqual({ sourceDatasetId: source.id, recipe });
    expect(
      describeDatasetTransform(source, decoded!.recipe, 'Count').rows,
    ).toEqual([[7, 1]]);
    decoded!.recipe.calculations![0].name = 'New draft';
    decoded!.recipe.calculations![1].right = { kind: 'constant', value: '1' };
    decoded!.recipe.filter!.value = '8';
    expect(dataset.source.recipe).toEqual(recipe);
  });

  it('rejects non-derived metadata and invalid or self-referencing source IDs', () => {
    const filter = { fieldId, operator: 'present' };
    const dataset = savedRecipe(1, { filter });
    const patches: Dataset['source'][] = [
      { format: 'csv' },
      { sourceDatasetId: '' },
      { sourceDatasetId: dataset.id },
    ];
    for (const patch of patches)
      expect(
        readDatasetTransformRecipe({
          ...dataset,
          source: { ...dataset.source, ...patch },
        }),
      ).toBeNull();
  });

  it.each<[string, Json, Json]>([
    ['future version', 3, { filter: { fieldId, operator: 'missing' } }],
    ['string version', '1', { filter: { fieldId, operator: 'missing' } }],
    ['invalid recipe object', 1, []],
    ['no operations', 1, {}],
    ['unknown operation', 1, { project: true }],
    ['v1 calculation list', 1, { calculations: [calculation] }],
    [
      'v2 legacy calculation',
      2,
      { calculations: [calculation], calculation: legacyColumn },
    ],
    ['v2 without a list', 2, { filter: { fieldId, operator: 'missing' } }],
    ['empty list', 2, { calculations: [] }],
    [
      'unbounded list',
      2,
      {
        calculations: Array.from(
          { length: MAX_DATASET_TRANSFORM_COLUMNS + 1 },
          () => calculation,
        ),
      },
    ],
    [
      'bad calculation key',
      2,
      { calculations: [{ ...calculation, key: 'calculated:129' }] },
    ],
    [
      'duplicate calculation key',
      2,
      { calculations: [calculation, calculation] },
    ],
    [
      'forward column reference',
      2,
      { calculations: [dependentCalculation, calculation] },
    ],
    [
      'unknown arithmetic operator',
      1,
      { calculation: { ...legacyColumn, operator: 'power' } },
    ],
    [
      'invalid operand shape',
      1,
      {
        calculation: { ...legacyColumn, right: { kind: 'constant', value: 3 } },
      },
    ],
    [
      'filter missing its input',
      1,
      { filter: { fieldId, operator: 'equals' } },
    ],
    [
      'filter with extraneous input',
      1,
      { filter: { fieldId, operator: 'missing', value: '' } },
    ],
    [
      'undeclared calculated field',
      1,
      { filter: { fieldId: DATASET_CALCULATED_KEY, operator: 'missing' } },
    ],
    ['missing group value column', 1, { group: { fieldId, operation: 'sum' } }],
    [
      'group with unsupported operation',
      1,
      { group: { fieldId, operation: 'median' } },
    ],
    [
      'sort by aggregate without grouping',
      1,
      { sort: { column: DATASET_AGGREGATE_KEY, direction: 'asc' } },
    ],
    [
      'sort with invalid direction',
      1,
      { sort: { column: fieldId, direction: 'down' } },
    ],
  ])('rejects %s', (_description, version, recipe) => {
    expect(readDatasetTransformRecipe(savedRecipe(version, recipe))).toBeNull();
  });
});
