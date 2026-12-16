import {
  CURRENT_VERSION,
  DEFAULT_LIMITS,
  type Dataset,
  type Field,
  type Json,
} from '@koxora/project';
import {
  MAX_DATASET_EXPRESSION_TOKENS,
  type DatasetExpressionToken,
} from './dataset-transform-expression';
import { getDatasetTransformSourceFields } from './dataset-transform-mapping';
import { DelimitedDataError, parseDatasetCellInput } from './delimited-data';

export const DATASET_AGGREGATE_KEY = 'aggregate';
export const DATASET_CALCULATED_KEY = 'calculated';
export const MAX_DATASET_TRANSFORM_COLUMNS = 128;

const maxRows = 5_000;
const maxCells = 100_000;
const maxExpressionSteps = 1_000_000;
const maxInputLength = 16_384;
const maxNameLength = 4_096;

export type DatasetArithmeticOperator =
  'add' | 'subtract' | 'multiply' | 'divide';

export type DatasetCalculationOperand =
  { kind: 'field'; fieldId: string } | { kind: 'constant'; value: string };

export type DatasetCalculatedColumn = { key: string; name: string } & (
  | {
      operator: DatasetArithmeticOperator;
      left: DatasetCalculationOperand;
      right: DatasetCalculationOperand;
    }
  | { expression: readonly DatasetExpressionToken[] }
);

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
  calculation?: {
    name: string;
    fieldId: string;
    operator: DatasetArithmeticOperator;
    right: DatasetCalculationOperand;
  };
  calculations?: readonly DatasetCalculatedColumn[];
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
  zeroDivisions?: number;
}

export class DatasetTransformError extends Error {
  constructor(
    public readonly code:
      | 'recipe'
      | 'value'
      | 'limit'
      | 'number'
      | 'title'
      | 'empty'
      | 'calculationName'
      | 'constantValue'
      | 'expressionSyntax'
      | 'expressionColumn'
      | 'expressionLimit',
  ) {
    super(code);
  }
}

export function datasetCalculations(
  recipe: DatasetTransformRecipe,
): readonly DatasetCalculatedColumn[] {
  const { calculation, calculations } = recipe;
  if (calculations !== undefined) {
    if (calculation !== undefined || !Array.isArray(calculations))
      throw new DatasetTransformError('recipe');
    return calculations;
  }
  if (!calculation) return [];
  const { name, fieldId, operator, right } = calculation;
  return [
    {
      key: DATASET_CALCULATED_KEY,
      name,
      operator,
      left: { kind: 'field', fieldId },
      right,
    },
  ];
}

export function isDatasetCalculationKey(key: unknown): key is string {
  if (key === DATASET_CALCULATED_KEY) return true;
  if (typeof key !== 'string') return false;
  const indexed = /^calculated:([1-9]\d{0,2})$/.exec(key);
  return (
    indexed !== null && Number(indexed[1]) <= MAX_DATASET_TRANSFORM_COLUMNS
  );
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
type DatasetRows = Pick<Dataset, 'fields' | 'rows'>;
type Calculation = (row: Row, onZeroDivision: () => void) => Json;

function validName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= maxNameLength &&
    !Array.from(name).some(
      (value) => value.charCodeAt(0) < 32 || value.charCodeAt(0) === 127,
    )
  );
}

function scalarField(fields: readonly Field[], id: string): Field {
  const field = fields.find((candidate) => candidate.id === id);
  if (!field || field.type === 'json')
    throw new DatasetTransformError('recipe');
  return field;
}

function supportedNumber(value: Json): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value))
  );
}

function parseConstant(input: string): number {
  if (typeof input !== 'string')
    throw new DatasetTransformError('constantValue');
  if (input.length > maxInputLength) throw new DatasetTransformError('limit');
  try {
    const value = parseDatasetCellInput(
      { type: 'number', nullable: false },
      input,
    );
    if (typeof value === 'number') return value;
  } catch (error) {
    if (!(error instanceof DelimitedDataError)) throw error;
  }
  throw new DatasetTransformError('constantValue');
}

function calculationOperand(
  fields: ReadonlyMap<string, Field['type']>,
  operand: DatasetCalculationOperand,
  fieldError: 'recipe' | 'expressionColumn' = 'recipe',
): Calculation {
  if (operand?.kind === 'constant') {
    const value = parseConstant(operand.value);
    return () => value;
  }
  if (operand?.kind !== 'field' || fields.get(operand.fieldId) !== 'number')
    throw new DatasetTransformError(fieldError);
  const { fieldId } = operand;
  return (row) => row[fieldId];
}

function arithmeticOperation(
  operator: DatasetArithmeticOperator,
  operatorError: 'recipe' | 'expressionSyntax',
): (left: number, right: number) => number {
  switch (operator) {
    case 'add':
      return (left, right) => left + right;
    case 'subtract':
      return (left, right) => left - right;
    case 'multiply':
      return (left, right) => left * right;
    case 'divide':
      return (left, right) => left / right;
    default:
      throw new DatasetTransformError(operatorError);
  }
}

function binaryCalculation(
  operator: DatasetArithmeticOperator,
  left: Calculation,
  right: Calculation,
  operatorError: 'recipe' | 'expressionSyntax' = 'recipe',
): Calculation {
  const evaluate = arithmeticOperation(operator, operatorError);
  return (row, onZeroDivision) => {
    const leftValue = left(row, onZeroDivision);
    const rightValue = right(row, onZeroDivision);
    if (leftValue === null || rightValue === null) return null;
    if (!supportedNumber(leftValue) || !supportedNumber(rightValue))
      throw new DatasetTransformError('number');
    if (operator === 'divide' && rightValue === 0) {
      onZeroDivision();
      return null;
    }
    const result = evaluate(leftValue, rightValue);
    if (
      !supportedNumber(result) ||
      ((operator === 'multiply' || operator === 'divide') &&
        result === 0 &&
        leftValue !== 0 &&
        rightValue !== 0)
    )
      throw new DatasetTransformError('number');
    return result === 0 ? 0 : result;
  };
}

function expressionCalculation(
  fields: ReadonlyMap<string, Field['type']>,
  expression: readonly DatasetExpressionToken[],
): Calculation {
  const stack: Calculation[] = [];
  for (const token of expression) {
    if (
      !token ||
      typeof token !== 'object' ||
      Array.isArray(token) ||
      Object.keys(token).length !== 2 ||
      !Object.hasOwn(token, 'kind')
    )
      throw new DatasetTransformError('expressionSyntax');
    if (token.kind === 'field' || token.kind === 'constant') {
      if (!Object.hasOwn(token, token.kind === 'field' ? 'fieldId' : 'value'))
        throw new DatasetTransformError('expressionSyntax');
      stack.push(calculationOperand(fields, token, 'expressionColumn'));
      continue;
    }
    if (token.kind !== 'operator' || !Object.hasOwn(token, 'operator'))
      throw new DatasetTransformError('expressionSyntax');
    const right = stack.pop();
    if (!right) throw new DatasetTransformError('expressionSyntax');
    if (token.operator === 'negate') {
      stack.push(binaryCalculation('subtract', () => 0, right));
      continue;
    }
    const left = stack.pop();
    if (!left) throw new DatasetTransformError('expressionSyntax');
    stack.push(
      binaryCalculation(token.operator, left, right, 'expressionSyntax'),
    );
  }
  if (stack.length !== 1) throw new DatasetTransformError('expressionSyntax');
  return (row, onZeroDivision) => {
    const value = stack[0](row, onZeroDivision);
    if (value !== null && !supportedNumber(value))
      throw new DatasetTransformError('number');
    return value === 0 ? 0 : value;
  };
}

function calculateRows(
  source: DatasetRows,
  calculations: readonly DatasetCalculatedColumn[],
): DatasetRows & { zeroDivisions: number } {
  const available = new Map(source.fields.map(({ id, type }) => [id, type]));
  let expressionSteps = 0;
  const compiled = Array.from(calculations, (calculation) => {
    if (
      !isDatasetCalculationKey(calculation?.key) ||
      available.has(calculation.key)
    )
      throw new DatasetTransformError('recipe');
    const { key } = calculation;
    const name =
      typeof calculation.name === 'string' ? calculation.name.trim() : '';
    if (!validName(name)) throw new DatasetTransformError('calculationName');
    const field: Field = {
      id: key,
      name,
      type: 'number',
      nullable: false,
      extensions: {},
    };
    let evaluate: Calculation;
    if ('expression' in calculation) {
      const { expression } = calculation;
      if (
        !Array.isArray(expression) ||
        'operator' in calculation ||
        'left' in calculation ||
        'right' in calculation
      )
        throw new DatasetTransformError('expressionSyntax');
      expressionSteps += expression.length;
      if (
        expression.length > MAX_DATASET_EXPRESSION_TOKENS ||
        expressionSteps * source.rows.length > maxExpressionSteps
      )
        throw new DatasetTransformError('expressionLimit');
      evaluate = expressionCalculation(available, expression);
    } else {
      evaluate = binaryCalculation(
        calculation.operator,
        calculationOperand(available, calculation.left),
        calculationOperand(available, calculation.right),
      );
    }
    available.set(key, field.type);
    return { field, evaluate };
  });
  let zeroDivisions = 0;
  const rows = source.rows.map((sourceRow) => {
    const row = { ...sourceRow };
    let dividedByZero = false;
    const onZeroDivision = () => {
      dividedByZero = true;
    };
    for (const { field, evaluate } of compiled) {
      const value = evaluate(row, onZeroDivision);
      if (value === null) field.nullable = true;
      row[field.id] = value;
    }
    if (dividedByZero) zeroDivisions++;
    return row;
  });
  return {
    fields: [...source.fields, ...compiled.map(({ field }) => field)],
    rows,
    zeroDivisions,
  };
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
  source: DatasetRows,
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
  if (value.length > maxInputLength) throw new DatasetTransformError('limit');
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
  if (!supportedNumber(result)) throw new DatasetTransformError('number');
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
      if (!supportedNumber(value)) throw new DatasetTransformError('number');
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
  const calculations = datasetCalculations(recipe);
  const columnCount = source.fields.length + calculations.length;
  if (
    source.rows.length > maxRows ||
    columnCount > MAX_DATASET_TRANSFORM_COLUMNS ||
    source.rows.length * columnCount > maxCells
  )
    throw new DatasetTransformError('limit');
  const working = calculations.length
    ? calculateRows(source, calculations)
    : { fields: source.fields, rows: source.rows, zeroDivisions: 0 };
  const { fields, zeroDivisions } = working;
  const filtered = filterRows(working, recipe.filter);
  const result = recipe.group
    ? groupRows(fields, filtered, recipe.group, aggregateName)
    : {
        columns: fields.map(({ id, name, type, nullable }) => ({
          key: id,
          name,
          type,
          nullable,
        })),
        rows: filtered.map((row) => fields.map(({ id }) => row[id])),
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
  const preview: DatasetTransformPreview = {
    ...result,
    matchedRows: filtered.length,
  };
  if (zeroDivisions > 0) preview.zeroDivisions = zeroDivisions;
  return preview;
}

function operandMetadata(operand: DatasetCalculationOperand): Json {
  return operand.kind === 'field'
    ? { kind: operand.kind, fieldId: operand.fieldId }
    : { kind: operand.kind, value: operand.value };
}

function recipeMetadata(recipe: DatasetTransformRecipe): {
  [key: string]: Json;
} {
  const saved: { [key: string]: Json } = {};
  if (recipe.calculation) {
    const { name, fieldId, operator, right } = recipe.calculation;
    saved.calculation = {
      name: name.trim(),
      fieldId,
      operator,
      right: operandMetadata(right),
    };
  }
  if (recipe.calculations?.length) {
    saved.calculations = recipe.calculations.map((column): Json => {
      const { key, name } = column;
      if ('expression' in column) {
        return {
          key,
          name: name.trim(),
          expression: column.expression.map((token): Json =>
            token.kind === 'operator'
              ? { kind: token.kind, operator: token.operator }
              : operandMetadata(token),
          ),
        };
      }
      return {
        key,
        name: name.trim(),
        operator: column.operator,
        left: operandMetadata(column.left),
        right: operandMetadata(column.right),
      };
    });
  }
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
  if (!validName(title)) throw new DatasetTransformError('title');
  const result = describeDatasetTransform(
    source,
    recipe,
    options.aggregateName,
  );
  if (!result.rows.length) throw new DatasetTransformError('empty');
  const sourceFields = getDatasetTransformSourceFields(recipe, source);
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
      version: recipe.calculations?.some((column) => 'expression' in column)
        ? 3
        : recipe.calculations?.length
          ? 2
          : 1,
      sourceDatasetId: source.id,
      sourceTitle: source.title,
      recipe: recipeMetadata(recipe),
      ...(sourceFields?.length && { sourceFields: [...sourceFields] }),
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
