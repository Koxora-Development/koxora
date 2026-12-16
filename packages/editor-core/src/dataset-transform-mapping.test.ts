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
  getDatasetTransformSourceFields,
  readDatasetTransformSourceFields,
  remapDatasetTransformRecipe,
  suggestDatasetTransformFieldMapping,
  type DatasetTransformSourceField,
} from './dataset-transform-mapping';
import { readDatasetTransformRecipe } from './dataset-transform-recipe';
import {
  createDerivedDataset,
  DATASET_AGGREGATE_KEY,
  DATASET_CALCULATED_KEY,
  describeDatasetTransform,
  type DatasetTransformRecipe,
} from './dataset-transform';

const makeId = () => crypto.randomUUID();
const options = { title: 'Result', aggregateName: 'Summary', makeId };

function dataset(
  columns: readonly (readonly [string, Field['type']])[],
  rows: readonly (readonly Json[])[] = [],
): Dataset {
  const fields: Field[] = columns.map(([name, type]) => ({
    id: makeId(),
    name,
    type,
    nullable: true,
    extensions: {},
  }));
  return {
    id: makeId(),
    schemaVersion: CURRENT_VERSION,
    title: 'Sales',
    fields,
    rows: rows.map((row) =>
      Object.fromEntries(fields.map(({ id }, index) => [id, row[index]])),
    ),
    source: { format: 'csv' },
    extensions: {},
  };
}

function fieldDescription({ id, name, type }: Field) {
  return { id, name, type };
}

describe('dataset transformation source mapping', () => {
  it('rebinds original fields while retaining chained calculations and aggregate sorting', () => {
    const source = dataset([
      ['Quantity', 'number'],
      ['Price', 'number'],
      ['Region', 'string'],
      ['Ready', 'boolean'],
      ['Notes', 'json'],
    ]);
    const [quantity, price, region, ready] = source.fields;
    const target = dataset(
      [
        ['Ready', 'boolean'],
        ['Extra', 'date'],
        ['Unit price', 'number'],
        ['Quantity', 'number'],
        ['Region', 'string'],
      ],
      [
        [true, null, 2, 5, 'West'],
        [true, null, 3, 5, 'East'],
        [true, null, 3, 2, 'West'],
        [false, null, 4, 8, 'East'],
      ],
    );
    const [targetReady, , targetPrice, targetQuantity, targetRegion] =
      target.fields;
    const recipe: DatasetTransformRecipe = {
      calculations: [
        {
          key: 'calculated:1',
          name: 'Gross',
          operator: 'multiply',
          left: { kind: 'field', fieldId: quantity.id },
          right: { kind: 'field', fieldId: price.id },
        },
        {
          key: 'calculated:2',
          name: 'Adjusted',
          operator: 'subtract',
          left: { kind: 'field', fieldId: 'calculated:1' },
          right: { kind: 'constant', value: '1,5' },
        },
      ],
      filter: { fieldId: ready.id, operator: 'equals', value: 'true' },
      group: {
        fieldId: region.id,
        operation: 'sum',
        valueFieldId: 'calculated:2',
      },
      sort: { column: DATASET_AGGREGATE_KEY, direction: 'desc' },
    };
    const before = structuredClone(recipe);
    const fields = getDatasetTransformSourceFields(recipe, source);
    expect(fields).toEqual(
      [quantity, price, region, ready].map(fieldDescription),
    );
    const suggested = suggestDatasetTransformFieldMapping(fields!, target);
    expect(suggested).toEqual({
      [quantity.id]: targetQuantity.id,
      [region.id]: targetRegion.id,
      [ready.id]: targetReady.id,
    });
    expect(
      remapDatasetTransformRecipe(recipe, fields!, target, suggested),
    ).toBe(null);
    const remapped = remapDatasetTransformRecipe(recipe, fields!, target, {
      ...suggested,
      [price.id]: targetPrice.id,
    });
    expect(remapped).toEqual({
      ...recipe,
      calculations: [
        {
          ...recipe.calculations![0],
          left: { kind: 'field', fieldId: targetQuantity.id },
          right: { kind: 'field', fieldId: targetPrice.id },
        },
        recipe.calculations![1],
      ],
      filter: { ...recipe.filter, fieldId: targetReady.id },
      group: { ...recipe.group, fieldId: targetRegion.id },
    });
    expect(describeDatasetTransform(target, remapped!, 'Total').rows).toEqual([
      ['East', 13.5],
      ['West', 13],
    ]);
    expect(recipe).toEqual(before);
  });

  it('rewrites legacy arithmetic, a source aggregate input and sorting by a source group', () => {
    const source = dataset([
      ['Units', 'number'],
      ['Price', 'number'],
      ['Region', 'string'],
    ]);
    const [units, price, region] = source.fields;
    const target = dataset([
      ['Price', 'number'],
      ['Region', 'string'],
      ['Units', 'number'],
    ]);
    const [targetPrice, targetRegion, targetUnits] = target.fields;
    const recipe: DatasetTransformRecipe = {
      calculation: {
        fieldId: units.id,
        name: 'Gross',
        operator: 'multiply',
        right: { kind: 'field', fieldId: price.id },
      },
      filter: { fieldId: DATASET_CALCULATED_KEY, operator: 'present' },
      group: { fieldId: region.id, operation: 'mean', valueFieldId: price.id },
      sort: { column: region.id, direction: 'asc' },
    };
    const fields = getDatasetTransformSourceFields(recipe, source);
    expect(fields).toEqual(source.fields.map(fieldDescription));
    expect(
      remapDatasetTransformRecipe(
        recipe,
        fields!,
        target,
        suggestDatasetTransformFieldMapping(fields!, target),
      ),
    ).toEqual({
      ...recipe,
      calculation: {
        ...recipe.calculation,
        fieldId: targetUnits.id,
        right: { kind: 'field', fieldId: targetPrice.id },
      },
      group: {
        fieldId: targetRegion.id,
        operation: 'mean',
        valueFieldId: targetPrice.id,
      },
      sort: { column: targetRegion.id, direction: 'asc' },
    });
  });

  it('requires an explicit, distinct and type-compatible destination for each referenced field', () => {
    const source = dataset([
      ['Amount', 'number'],
      ['Amount', 'number'],
    ]);
    const [left, right] = source.fields;
    const recipe: DatasetTransformRecipe = {
      calculation: {
        fieldId: left.id,
        name: 'Sum',
        operator: 'add',
        right: { kind: 'field', fieldId: right.id },
      },
    };
    const fields = getDatasetTransformSourceFields(recipe, source)!;
    const target = dataset([
      ['Amount', 'number'],
      ['Other', 'number'],
      ['Amount', 'string'],
    ]);
    const [amount, other, text] = target.fields;
    expect(suggestDatasetTransformFieldMapping(fields, target)).toEqual({});
    expect(
      suggestDatasetTransformFieldMapping(
        [{ ...fields[0], name: 'Name' }],
        dataset([
          ['Name', 'number'],
          ['Name', 'number'],
        ]),
      ),
    ).toEqual({});
    for (const invalid of [amount.id, text.id, makeId()])
      expect(
        remapDatasetTransformRecipe(recipe, fields, target, {
          [left.id]: amount.id,
          [right.id]: invalid,
        }),
      ).toBeNull();
    expect(
      remapDatasetTransformRecipe(recipe, fields, target, {
        [left.id]: amount.id,
        [right.id]: other.id,
      }),
    ).not.toBeNull();
  });

  it('accepts a constant-only calculation without stored source fields', () => {
    const target = dataset([['Label', 'string']], [['One']]);
    const recipe: DatasetTransformRecipe = {
      calculations: [
        {
          key: 'calculated:1',
          name: 'Constant',
          operator: 'add',
          left: { kind: 'constant', value: '2' },
          right: { kind: 'constant', value: '3' },
        },
      ],
    };
    expect(getDatasetTransformSourceFields(recipe, target)).toEqual([]);
    expect(readDatasetTransformSourceFields(recipe, target)).toEqual([]);
    expect(remapDatasetTransformRecipe(recipe, [], target, {})).toEqual(recipe);
  });

  it('recovers referenced field descriptions after reopening an archive without the original source', async () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Unused', 'string'],
      ],
      [[4, 'North']],
    );
    const recipe: DatasetTransformRecipe = {
      sort: { column: source.fields[0].id, direction: 'desc' },
    };
    const result = createDerivedDataset(source, recipe, options);
    const project = createProject('Book', makeId, '2026-12-14T08:00:00.000Z');
    const archived = synchronizeIndexes({ ...project, datasets: [result] });
    const [reopened] = (await importProject(await exportProject(archived)))
      .datasets;
    const saved = readDatasetTransformRecipe(reopened);
    expect(saved).toEqual({ sourceDatasetId: source.id, recipe });
    const descriptions = readDatasetTransformSourceFields(
      saved!.recipe,
      reopened,
    );
    expect(descriptions).toEqual([fieldDescription(source.fields[0])]);
    const target = dataset([['Amount', 'number']], [[3], [5]]);
    const remapped = remapDatasetTransformRecipe(
      recipe,
      descriptions!,
      target,
      suggestDatasetTransformFieldMapping(descriptions!, target),
    );
    const reused = createDerivedDataset(target, remapped!, options);
    expect(reused.source.sourceDatasetId).toBe(target.id);
    expect(reused.source.sourceFields).toEqual([
      fieldDescription(target.fields[0]),
    ]);
    expect(reused.rows.map((row) => row[reused.fields[0].id])).toEqual([5, 3]);
  });

  it('remaps expression references after reopening an archive without the original source', async () => {
    const source = dataset(
      [
        ['Units', 'number'],
        ['Price', 'number'],
        ['Unused', 'string'],
      ],
      [[3, 5, 'West']],
    );
    const [units, price] = source.fields;
    const recipe = {
      calculations: [
        {
          key: 'calculated:1',
          name: 'Adjusted units',
          operator: 'multiply',
          left: { kind: 'field', fieldId: units.id },
          right: { kind: 'constant', value: '2' },
        },
        {
          key: 'calculated:2',
          name: 'Total',
          expression: [
            { kind: 'field', fieldId: 'calculated:1' },
            { kind: 'field', fieldId: price.id },
            { kind: 'operator', operator: 'multiply' },
            { kind: 'constant', value: '1,5' },
            { kind: 'operator', operator: 'add' },
          ],
        },
      ],
    } as const;
    const result = createDerivedDataset(source, recipe, options);
    const project = createProject('Book', makeId, '2026-12-14T08:00:00.000Z');
    const archived = synchronizeIndexes({ ...project, datasets: [result] });
    const [reopened] = (await importProject(await exportProject(archived)))
      .datasets;
    const saved = readDatasetTransformRecipe(reopened);
    expect(saved).toEqual({ sourceDatasetId: source.id, recipe });
    const descriptions = readDatasetTransformSourceFields(
      saved!.recipe,
      reopened,
    );
    expect(descriptions).toEqual([units, price].map(fieldDescription));

    const target = dataset(
      [
        ['Branch', 'string'],
        ['Unit price', 'number'],
        ['Quantity', 'number'],
      ],
      [['South', 4, 9]],
    );
    const [, newPrice, newUnits] = target.fields;
    const remapped = remapDatasetTransformRecipe(
      saved!.recipe,
      descriptions!,
      target,
      {
        [units.id]: newUnits.id,
        [price.id]: newPrice.id,
      },
    );
    const [binary, expression] = recipe.calculations;
    expect(remapped).toEqual({
      calculations: [
        { ...binary, left: { kind: 'field', fieldId: newUnits.id } },
        {
          ...expression,
          expression: [
            expression.expression[0],
            { kind: 'field', fieldId: newPrice.id },
            ...expression.expression.slice(2),
          ],
        },
      ],
    });
    expect(describeDatasetTransform(target, remapped!, '').rows).toEqual([
      ['South', 4, 9, 18, 73.5],
    ]);
    expect(saved!.recipe).toEqual(recipe);
  });

  it('retains the original position of a referenced column with a duplicate name', () => {
    const source = dataset(
      [
        ['Amount', 'number'],
        ['Amount', 'number'],
      ],
      [[4, 9]],
    );
    const [, referenced] = source.fields;
    const recipe: DatasetTransformRecipe = {
      sort: { column: referenced.id, direction: 'desc' },
    };
    const fields = getDatasetTransformSourceFields(recipe, source);
    expect(fields).toEqual([{ ...fieldDescription(referenced), position: 2 }]);
    const snapshot = createDerivedDataset(source, recipe, options);
    const saved = readDatasetTransformSourceFields(recipe, snapshot);
    expect(saved).toEqual(fields);
    const target = dataset([['Amount', 'number']]);
    expect(suggestDatasetTransformFieldMapping(saved!, target)).toEqual({});
    expect(
      remapDatasetTransformRecipe(recipe, saved!, target, {
        [referenced.id]: target.fields[0].id,
      }),
    ).toEqual({ sort: { column: target.fields[0].id, direction: 'desc' } });
  });

  it('keeps old archives usable with a live source and rejects malformed stored descriptions', () => {
    const source = dataset([
      ['Amount', 'number'],
      ['Region', 'string'],
    ]);
    const [amount, region] = source.fields;
    const recipe: DatasetTransformRecipe = {
      group: { fieldId: region.id, operation: 'sum', valueFieldId: amount.id },
    };
    const liveFields = getDatasetTransformSourceFields(recipe, source);
    expect(liveFields).toEqual(source.fields.map(fieldDescription));
    expect(getDatasetTransformSourceFields(recipe, dataset([]))).toBeNull();
    expect(readDatasetTransformSourceFields(recipe, source)).toBeNull();
    const [originalAmount, originalRegion] = liveFields!;
    const malformed: (DatasetTransformSourceField | null)[][] = [
      [originalAmount],
      [originalAmount, originalAmount],
      [originalAmount, { ...originalRegion, type: 'json' }],
      [originalAmount, { ...originalRegion, id: makeId() }],
      [originalAmount, { ...originalRegion, name: ' ' }],
      [originalAmount, { ...originalRegion, position: 0 }],
      [originalAmount, { ...originalRegion, position: 1.5 }],
      [
        { ...originalAmount, position: 1 },
        { ...originalRegion, position: 1 },
      ],
      [originalAmount, null],
    ];
    for (const sourceFields of malformed)
      expect(
        readDatasetTransformSourceFields(recipe, {
          ...source,
          source: { ...source.source, sourceFields },
        }),
      ).toBeNull();
  });
});
