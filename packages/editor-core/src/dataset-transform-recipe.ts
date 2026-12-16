import { isId, type Dataset, type Json } from '@koxora/project';
import {
  DATASET_AGGREGATE_KEY,
  DATASET_CALCULATED_KEY,
  isDatasetCalculationKey,
  MAX_DATASET_TRANSFORM_COLUMNS,
  type DatasetCalculatedColumn,
  type DatasetCalculationOperand,
  type DatasetTransformRecipe,
} from './dataset-transform';
import {
  MAX_DATASET_EXPRESSION_TOKENS,
  type DatasetExpressionToken,
} from './dataset-transform-expression';
import { DelimitedDataError, parseDatasetCellInput } from './delimited-data';

const arithmeticOperators = ['add', 'subtract', 'multiply', 'divide'] as const;
const filterOperators = [
  'equals',
  'notEquals',
  'contains',
  'greater',
  'atLeast',
  'less',
  'atMost',
  'missing',
  'present',
] as const;
const downstreamKeys = ['filter', 'group', 'sort'] as const;
const maxNameLength = 4_096;
const maxInputLength = 16_384;

function readObject(
  value: Json | undefined,
  required: readonly string[],
  optional: readonly string[] = [],
): { [key: string]: Json | undefined } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every(
      (key) => required.includes(key) || optional.includes(key),
    )
    ? value
    : null;
}

function isName(value: Json | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxNameLength &&
    !Array.from(value).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  );
}

function isColumn(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
): value is string {
  return typeof value === 'string' && (isId(value) || calculated.has(value));
}

function readOperand(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
): DatasetCalculationOperand | null {
  const operand = readObject(value, ['kind'], ['fieldId', 'value']);
  if (!operand) return null;
  if (
    operand.kind === 'field' &&
    !Object.hasOwn(operand, 'value') &&
    isColumn(operand.fieldId, calculated)
  )
    return { kind: 'field', fieldId: operand.fieldId };
  if (
    operand.kind === 'constant' &&
    !Object.hasOwn(operand, 'fieldId') &&
    typeof operand.value === 'string' &&
    operand.value.trim().length > 0 &&
    operand.value.length <= maxInputLength
  )
    return { kind: 'constant', value: operand.value };
  return null;
}

function readLegacyCalculation(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
): NonNullable<DatasetTransformRecipe['calculation']> | null {
  const stored = readObject(value, ['name', 'fieldId', 'operator', 'right']);
  if (!stored) return null;
  const { name, fieldId } = stored;
  const operator = arithmeticOperators.find((op) => op === stored.operator);
  const right = readOperand(stored.right, calculated);
  return isName(name) && isId(fieldId) && operator && right
    ? { name, fieldId, operator, right }
    : null;
}

function readExpression(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
): DatasetExpressionToken[] | null {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_DATASET_EXPRESSION_TOKENS
  )
    return null;

  let stackSize = 0;
  const expression: DatasetExpressionToken[] = [];
  for (const token of value) {
    const stored = readObject(token, ['kind', 'operator']);
    if (stored?.kind === 'operator') {
      const operator =
        stored.operator === 'negate'
          ? 'negate'
          : arithmeticOperators.find((op) => op === stored.operator);
      const arity = operator === 'negate' ? 1 : 2;
      if (!operator || stackSize < arity) return null;
      stackSize += 1 - arity;
      expression.push({ kind: 'operator', operator });
    } else {
      const operand = readOperand(token, calculated);
      if (!operand) return null;
      if (operand.kind === 'constant') {
        try {
          parseDatasetCellInput(
            { type: 'number', nullable: false },
            operand.value,
          );
        } catch (error) {
          if (!(error instanceof DelimitedDataError)) throw error;
          return null;
        }
      }
      stackSize++;
      expression.push(operand);
    }
  }
  return stackSize === 1 ? expression : null;
}

function readCalculations(
  value: Json | undefined,
  calculated: Set<string>,
  version: 2 | 3,
): DatasetCalculatedColumn[] | null {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_DATASET_TRANSFORM_COLUMNS
  )
    return null;
  const calculations: DatasetCalculatedColumn[] = [];
  for (const column of value) {
    const expressionColumn =
      version === 3 ? readObject(column, ['key', 'name', 'expression']) : null;
    const stored =
      expressionColumn ??
      readObject(column, ['key', 'name', 'operator', 'left', 'right']);
    if (!stored) return null;
    const { key, name } = stored;
    if (!isDatasetCalculationKey(key) || calculated.has(key) || !isName(name))
      return null;
    if (expressionColumn) {
      const expression = readExpression(
        expressionColumn.expression,
        calculated,
      );
      if (!expression) return null;
      calculations.push({ key, name, expression });
    } else {
      const operator = arithmeticOperators.find((op) => op === stored.operator);
      const left = readOperand(stored.left, calculated);
      const right = readOperand(stored.right, calculated);
      if (!operator || !left || !right) return null;
      calculations.push({ key, name, operator, left, right });
    }
    calculated.add(key);
  }
  if (version === 3 && !calculations.some((column) => 'expression' in column))
    return null;
  return calculations;
}

function readFilter(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
): NonNullable<DatasetTransformRecipe['filter']> | null {
  const stored = readObject(value, ['fieldId', 'operator'], ['value']);
  if (!stored) return null;
  const { fieldId } = stored;
  const operator = filterOperators.find((op) => op === stored.operator);
  if (!isColumn(fieldId, calculated) || !operator) return null;
  if (operator === 'missing' || operator === 'present')
    return Object.hasOwn(stored, 'value') ? null : { fieldId, operator };
  return typeof stored.value === 'string' &&
    stored.value.length <= maxInputLength
    ? { fieldId, operator, value: stored.value }
    : null;
}

function readGroup(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
): NonNullable<DatasetTransformRecipe['group']> | null {
  const stored = readObject(value, ['fieldId', 'operation'], ['valueFieldId']);
  if (!stored) return null;
  const { fieldId, operation, valueFieldId } = stored;
  if (!isColumn(fieldId, calculated)) return null;
  if (operation === 'count')
    return Object.hasOwn(stored, 'valueFieldId')
      ? null
      : { fieldId, operation };
  return (operation === 'sum' || operation === 'mean') &&
    isColumn(valueFieldId, calculated)
    ? { fieldId, operation, valueFieldId }
    : null;
}

function readSort(
  value: Json | undefined,
  calculated: ReadonlySet<string>,
  group: DatasetTransformRecipe['group'],
): NonNullable<DatasetTransformRecipe['sort']> | null {
  const stored = readObject(value, ['column', 'direction']);
  if (!stored) return null;
  const { column, direction } = stored;
  if (
    typeof column !== 'string' ||
    (direction !== 'asc' && direction !== 'desc')
  )
    return null;
  return (
    group
      ? column === group.fieldId || column === DATASET_AGGREGATE_KEY
      : isColumn(column, calculated)
  )
    ? { column, direction }
    : null;
}

/** Decode inert provenance. The preview checks its columns against the current source. */
export function readDatasetTransformRecipe(
  dataset: Dataset,
): { sourceDatasetId: string; recipe: DatasetTransformRecipe } | null {
  const { format, version, sourceDatasetId } = dataset.source;
  if (
    format !== 'derived' ||
    (version !== 1 && version !== 2 && version !== 3) ||
    !isId(sourceDatasetId) ||
    sourceDatasetId === dataset.id
  )
    return null;
  const stored =
    version === 1
      ? readObject(
          dataset.source.recipe,
          [],
          ['calculation', ...downstreamKeys],
        )
      : readObject(dataset.source.recipe, ['calculations'], downstreamKeys);
  if (!stored || Object.keys(stored).length === 0) return null;

  const recipe: DatasetTransformRecipe = {};
  const calculated = new Set<string>();
  if (version !== 1) {
    const calculations = readCalculations(
      stored.calculations,
      calculated,
      version,
    );
    if (!calculations) return null;
    recipe.calculations = calculations;
  } else if (Object.hasOwn(stored, 'calculation')) {
    const calculation = readLegacyCalculation(stored.calculation, calculated);
    if (!calculation) return null;
    recipe.calculation = calculation;
    calculated.add(DATASET_CALCULATED_KEY);
  }
  if (Object.hasOwn(stored, 'filter')) {
    const filter = readFilter(stored.filter, calculated);
    if (!filter) return null;
    recipe.filter = filter;
  }
  if (Object.hasOwn(stored, 'group')) {
    const group = readGroup(stored.group, calculated);
    if (!group) return null;
    recipe.group = group;
  }
  if (Object.hasOwn(stored, 'sort')) {
    const sort = readSort(stored.sort, calculated, recipe.group);
    if (!sort) return null;
    recipe.sort = sort;
  }
  return { sourceDatasetId, recipe };
}
