import { isId, type Dataset, type Field } from '@koxora/project';
import type {
  DatasetCalculationOperand,
  DatasetTransformRecipe,
} from './dataset-transform';

export type DatasetTransformSourceField = Pick<
  Field,
  'id' | 'name' | 'type'
> & {
  position?: number;
};
export type DatasetTransformFieldMapping = Readonly<Record<string, string>>;

function mapRecipeFields(
  recipe: DatasetTransformRecipe,
  mapFieldId: (id: string) => string,
): DatasetTransformRecipe {
  const { calculation, calculations, filter, group, sort } = recipe;
  const mapped: DatasetTransformRecipe = {};
  const mapOperand = (operand: DatasetCalculationOperand) =>
    operand.kind === 'field'
      ? { ...operand, fieldId: mapFieldId(operand.fieldId) }
      : { ...operand };

  if (calculation)
    mapped.calculation = {
      ...calculation,
      fieldId: mapFieldId(calculation.fieldId),
      right: mapOperand(calculation.right),
    };
  if (calculations)
    mapped.calculations = calculations.map((column) =>
      'expression' in column
        ? {
            ...column,
            expression: column.expression.map((token) =>
              token.kind === 'operator' ? { ...token } : mapOperand(token),
            ),
          }
        : {
            ...column,
            left: mapOperand(column.left),
            right: mapOperand(column.right),
          },
    );
  if (filter)
    mapped.filter = { ...filter, fieldId: mapFieldId(filter.fieldId) };
  if (group) {
    const { fieldId, operation, valueFieldId } = group;
    mapped.group = { fieldId: mapFieldId(fieldId), operation };
    if (operation !== 'count' && valueFieldId !== undefined)
      mapped.group.valueFieldId = mapFieldId(valueFieldId);
  }
  if (sort) mapped.sort = { ...sort, column: mapFieldId(sort.column) };
  return mapped;
}

function sourceFieldIds(recipe: DatasetTransformRecipe): Set<string> {
  const ids = new Set<string>();
  mapRecipeFields(recipe, (id) => {
    if (isId(id)) ids.add(id);
    return id;
  });
  return ids;
}

export function getDatasetTransformSourceFields(
  recipe: DatasetTransformRecipe,
  source: Dataset,
): readonly DatasetTransformSourceField[] | null {
  const ids = sourceFieldIds(recipe);
  const nameCounts = new Map<string, number>();
  for (const { name } of source.fields)
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  const fields: DatasetTransformSourceField[] = [];
  source.fields.forEach(({ id, name, type }, index) => {
    if (type !== 'json' && ids.has(id))
      fields.push({
        id,
        name,
        type,
        ...((nameCounts.get(name) ?? 0) > 1 && { position: index + 1 }),
      });
  });
  return fields.length === ids.size ? fields : null;
}

export function readDatasetTransformSourceFields(
  recipe: DatasetTransformRecipe,
  snapshot: Dataset,
): readonly DatasetTransformSourceField[] | null {
  const ids = sourceFieldIds(recipe);
  if (!ids.size) return [];
  const savedFields = snapshot.source.sourceFields;
  if (!Array.isArray(savedFields) || savedFields.length !== ids.size)
    return null;
  const fields: DatasetTransformSourceField[] = [];
  const positions = new Set<number>();
  for (const savedField of savedFields) {
    if (
      !savedField ||
      typeof savedField !== 'object' ||
      Array.isArray(savedField)
    )
      return null;
    const hasPosition = Object.hasOwn(savedField, 'position');
    if (
      Object.keys(savedField).length !== (hasPosition ? 4 : 3) ||
      !Object.hasOwn(savedField, 'id') ||
      !Object.hasOwn(savedField, 'name') ||
      !Object.hasOwn(savedField, 'type')
    )
      return null;
    const { id, name, type, position } = savedField;
    if (
      !isId(id) ||
      !ids.delete(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 4_096 ||
      (type !== 'string' &&
        type !== 'number' &&
        type !== 'boolean' &&
        type !== 'date')
    )
      return null;
    const field: DatasetTransformSourceField = { id, name, type };
    if (hasPosition) {
      if (
        typeof position !== 'number' ||
        !Number.isSafeInteger(position) ||
        position < 1 ||
        positions.has(position)
      )
        return null;
      positions.add(position);
      field.position = position;
    }
    fields.push(field);
  }
  return fields;
}

export function suggestDatasetTransformFieldMapping(
  sourceFields: readonly DatasetTransformSourceField[],
  target: Dataset,
): DatasetTransformFieldMapping {
  const pairs: [string, string][] = [];
  for (const source of sourceFields) {
    if (source.position !== undefined) continue;
    const matches = (field: DatasetTransformSourceField) =>
      field.name === source.name && field.type === source.type;
    if (sourceFields.filter(matches).length !== 1) continue;
    const targets = target.fields.filter(matches);
    if (targets.length === 1) pairs.push([source.id, targets[0].id]);
  }
  return Object.fromEntries(pairs);
}

export function remapDatasetTransformRecipe(
  recipe: DatasetTransformRecipe,
  sourceFields: readonly DatasetTransformSourceField[],
  target: Dataset,
  mapping: DatasetTransformFieldMapping,
): DatasetTransformRecipe | null {
  const ids = sourceFieldIds(recipe);
  const original = new Map(sourceFields.map((field) => [field.id, field]));
  const destinations = new Map(target.fields.map((field) => [field.id, field]));
  const mappedFields = new Map<string, string>();
  const used = new Set<string>();
  for (const id of ids) {
    const source = original.get(id);
    const destination = destinations.get(mapping[id]);
    if (
      !source ||
      !destination ||
      !isId(destination.id) ||
      source.type === 'json' ||
      source.type !== destination.type ||
      used.has(destination.id)
    )
      return null;
    mappedFields.set(id, destination.id);
    used.add(destination.id);
  }
  return mapRecipeFields(recipe, (id) => mappedFields.get(id) ?? id);
}
