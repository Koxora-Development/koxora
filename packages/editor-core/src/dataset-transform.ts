import {
  CURRENT_VERSION,
  DEFAULT_LIMITS,
  type Dataset,
  type Field,
  type Json,
} from '@koxora/project';
import { DelimitedDataError, parseDatasetCellInput } from './delimited-data';

export const DATASET_AGGREGATE_KEY = 'aggregate';

const maxRows = 5_000;
const maxColumns = 128;
const maxCells = 100_000;
const maxFilterLength = 16_384;
const maxNameLength = 4_096;

export type DatasetFilterOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'greater'
  | 'atLeast'
  | 'less'
  | 'atMost'
  | 'missing'
  | 'present';

export interface DatasetTransformRecipe {
  filter?: { fieldId: string; operator: DatasetFilterOperator; value?: string };
  group?: {
    fieldId: string;
    operation: 'count' | 'sum' | 'mean';
    valueFieldId?: string;
  };
  sort?: { column: string; direction: 'asc' | 'desc' };
}

interface TransformColumn extends Pick<Field, 'name' | 'type' | 'nullable'> {
  key: string;
}

export interface DatasetTransformPreview {
  columns: readonly TransformColumn[];
  rows: readonly (readonly Json[])[];
  matchedRows: number;
}

export class DatasetTransformError extends Error {
  constructor(
    public readonly code:
      'recipe' | 'value' | 'limit' | 'number' | 'title' | 'empty',
  ) {
    super(code);
  }
}

export function datasetFilterOperators(
  type: Field['type'],
): readonly DatasetFilterOperator[] {
  switch (type) {
    case 'string':
      return ['equals', 'notEquals', 'contains', 'missing', 'present'];
    case 'number':
    case 'date':
      return [
        'equals',
        'notEquals',
        'greater',
        'atLeast',
        'less',
        'atMost',
        'missing',
        'present',
      ];
    case 'boolean':
      return ['equals', 'notEquals', 'missing', 'present'];
    case 'json':
      return [];
  }
}

type Scalar = string | number | boolean;
type Row = Dataset['rows'][number];

function scalarField(fields: readonly Field[], id: string): Field {
  const field = fields.find((candidate) => candidate.id === id);
  if (!field || field.type === 'json')
    throw new DatasetTransformError('recipe');
  return field;
}

function scalar(value: Json): Scalar | null {
  if (value !== null && typeof value === 'object')
    throw new DatasetTransformError('value');
  return value;
}

function compare(left: Scalar, right: Scalar): number {
  if (typeof left === 'string' && typeof right === 'string')
    return left === right ? 0 : left < right ? -1 : 1;
  if (typeof left === 'number' && typeof right === 'number')
    return left === right ? 0 : left < right ? -1 : 1;
  if (typeof left === 'boolean' && typeof right === 'boolean')
    return Number(left) - Number(right);
  throw new DatasetTransformError('value');
}

function filterRows(
  source: Dataset,
  filter: DatasetTransformRecipe['filter'],
): readonly Row[] {
  if (!filter) return source.rows;
  const field = scalarField(source.fields, filter.fieldId);
  const { operator, value } = filter;
  if (!datasetFilterOperators(field.type).includes(operator))
    throw new DatasetTransformError('recipe');
  if (operator === 'missing')
    return source.rows.filter((row) => row[field.id] === null);
  if (operator === 'present')
    return source.rows.filter((row) => row[field.id] !== null);
  if (typeof value !== 'string') throw new DatasetTransformError('value');
  if (value.length > maxFilterLength) throw new DatasetTransformError('limit');
  if (operator === 'contains') {
    const needle = value.toLowerCase();
    return source.rows.filter((row) => {
      const cell = row[field.id];
      return typeof cell === 'string' && cell.toLowerCase().includes(needle);
    });
  }
  let operand: Scalar | null;
  try {
    operand = parseDatasetCellInput(field, value);
  } catch (error) {
    if (error instanceof DelimitedDataError)
      throw new DatasetTransformError('value');
    throw error;
  }
  return source.rows.filter((row) => {
    const cell = scalar(row[field.id]);
    if (cell === null || operand === null) return false;
    const order = compare(cell, operand);
    switch (operator) {
      case 'equals':
        return order === 0;
      case 'notEquals':
        return order !== 0;
      case 'greater':
        return order > 0;
      case 'atLeast':
        return order >= 0;
      case 'less':
        return order < 0;
      case 'atMost':
        return order <= 0;
    }
  });
}

function sumOrMean(values: readonly number[], mean: boolean): number | null {
  if (!values.length) return null;
  let result: number;
  if (values.every(Number.isInteger)) {
    // Keep cancellation exact even when the intermediate total exceeds the safe range.
    const sum = values.reduce((total, value) => total + BigInt(value), 0n);
    const divisor = BigInt(mean ? values.length : 1);
    result = Number(sum / divisor) + Number(sum % divisor) / Number(divisor);
  } else {
    let sum = 0;
    let correction = 0;
    for (const value of values) {
      const next = sum + value;
      correction +=
        Math.abs(sum) >= Math.abs(value)
          ? sum - next + value
          : value - next + sum;
      sum = next;
    }
    const total = sum + correction;
    result = total / (mean ? values.length : 1);
    if (total !== 0 && result === 0) throw new DatasetTransformError('number');
  }
  if (
    !Number.isFinite(result) ||
    (Number.isInteger(result) && !Number.isSafeInteger(result))
  )
    throw new DatasetTransformError('number');
  return result === 0 ? 0 : result;
}

function groupRows(
  fields: readonly Field[],
  rows: readonly Row[],
  recipe: NonNullable<DatasetTransformRecipe['group']>,
  aggregateName: string,
): { columns: TransformColumn[]; rows: Json[][] } {
  const grouping = scalarField(fields, recipe.fieldId);
  const { operation } = recipe;
  if (operation !== 'count' && operation !== 'sum' && operation !== 'mean')
    throw new DatasetTransformError('recipe');
  const valueField =
    operation === 'count'
      ? undefined
      : fields.find((field) => field.id === recipe.valueFieldId);
  if (operation !== 'count' && valueField?.type !== 'number')
    throw new DatasetTransformError('recipe');
  if (!aggregateName.trim() || aggregateName.length > maxNameLength)
    throw new DatasetTransformError('title');

  const groups = new Map<Scalar | null, { count: number; values: number[] }>();
  for (const row of rows) {
    const key = scalar(row[grouping.id]);
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, values: [] };
      groups.set(key, group);
    }
    group.count++;
    if (valueField) {
      const value = row[valueField.id];
      if (value === null) continue;
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (Number.isInteger(value) && !Number.isSafeInteger(value))
      )
        throw new DatasetTransformError('number');
      group.values.push(value);
    }
  }
  return {
    columns: [
      {
        key: grouping.id,
        name: grouping.name,
        type: grouping.type,
        nullable: grouping.nullable,
      },
      {
        key: DATASET_AGGREGATE_KEY,
        name: aggregateName,
        type: 'number',
        nullable: operation !== 'count',
      },
    ],
    rows: Array.from(groups, ([key, group]) => [
      key,
      operation === 'count'
        ? group.count
        : sumOrMean(group.values, operation === 'mean'),
    ]),
  };
}

export function describeDatasetTransform(
  source: Dataset,
  recipe: DatasetTransformRecipe,
  aggregateName: string,
): DatasetTransformPreview {
  if (!source.fields.length) throw new DatasetTransformError('empty');
  if (
    source.rows.length > maxRows ||
    source.fields.length > maxColumns ||
    source.rows.length * source.fields.length > maxCells
  )
    throw new DatasetTransformError('limit');
  const filtered = filterRows(source, recipe.filter);
  const result = recipe.group
    ? groupRows(source.fields, filtered, recipe.group, aggregateName)
    : {
        columns: source.fields.map(({ id, name, type, nullable }) => ({
          key: id,
          name,
          type,
          nullable,
        })),
        rows: filtered.map((row) => source.fields.map(({ id }) => row[id])),
      };
  if (recipe.sort) {
    const { column, direction } = recipe.sort;
    const index = result.columns.findIndex(({ key }) => key === column);
    if (
      index === -1 ||
      result.columns[index].type === 'json' ||
      (direction !== 'asc' && direction !== 'desc')
    )
      throw new DatasetTransformError('recipe');
    result.rows.sort((first, second) => {
      const left = scalar(first[index]);
      const right = scalar(second[index]);
      if (left === null) return right === null ? 0 : 1;
      if (right === null) return -1;
      return direction === 'asc' ? compare(left, right) : compare(right, left);
    });
  }
  return { ...result, matchedRows: filtered.length };
}

function recipeMetadata(recipe: DatasetTransformRecipe): {
  [key: string]: Json;
} {
  const saved: { [key: string]: Json } = {};
  if (recipe.filter) {
    const { fieldId, operator, value } = recipe.filter;
    saved.filter = { fieldId, operator };
    if (operator !== 'missing' && operator !== 'present' && value !== undefined)
      saved.filter.value = value;
  }
  if (recipe.group) {
    const { fieldId, operation, valueFieldId } = recipe.group;
    saved.group = { fieldId, operation };
    if (operation !== 'count' && valueFieldId !== undefined)
      saved.group.valueFieldId = valueFieldId;
  }
  if (recipe.sort) {
    const { column, direction } = recipe.sort;
    saved.sort = { column, direction };
  }
  return saved;
}

export function createDerivedDataset(
  source: Dataset,
  recipe: DatasetTransformRecipe,
  options: { title: string; aggregateName: string; makeId: () => string },
): Dataset {
  const title = options.title.trim();
  if (
    !title ||
    title.length > maxNameLength ||
    Array.from(title).some(
      (value) => value.charCodeAt(0) < 32 || value.charCodeAt(0) === 127,
    )
  )
    throw new DatasetTransformError('title');
  const result = describeDatasetTransform(
    source,
    recipe,
    options.aggregateName,
  );
  if (!result.rows.length) throw new DatasetTransformError('empty');
  const id = options.makeId();
  const fields: Field[] = result.columns.map(({ name, type, nullable }) => ({
    id: options.makeId(),
    name,
    type,
    nullable,
    extensions: {},
  }));
  const dataset: Dataset = {
    id,
    schemaVersion: CURRENT_VERSION,
    title,
    fields,
    rows: result.rows.map((row) =>
      Object.fromEntries(
        fields.map((field, index) => {
          const value = row[index];
          return [
            field.id,
            value !== null && typeof value === 'object'
              ? structuredClone(value)
              : value,
          ];
        }),
      ),
    ),
    source: {
      format: 'derived',
      version: 1,
      sourceDatasetId: source.id,
      sourceTitle: source.title,
      recipe: recipeMetadata(recipe),
    },
    extensions: {},
  };
  if (
    new TextEncoder().encode(JSON.stringify(dataset)).byteLength >
    DEFAULT_LIMITS.jsonBytes
  )
    throw new DatasetTransformError('limit');
  return dataset;
}
