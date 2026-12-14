import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createDerivedDataset,
  DATASET_AGGREGATE_KEY,
  DATASET_CALCULATED_KEY,
  datasetFilterOperators,
  DatasetTransformError,
  describeDatasetTransform,
  type DatasetArithmeticOperator,
  type DatasetTransformRecipe,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Dataset } from '@koxora/project';

type Preview = ReturnType<typeof describeDatasetTransform>;
type Option = { value: string; label: string; disabled?: boolean };
type Column = { id: string; name: string; position: number };
const aggregations = ['count', 'sum', 'mean'] as const;
const arithmeticOperators: readonly DatasetArithmeticOperator[] = [
  'add',
  'subtract',
  'multiply',
  'divide',
];
const constantOperand = { kind: 'constant', value: '0' } as const;
const directions = ['asc', 'desc'] as const;

function columnOptions(
  columns: readonly Column[],
  numbered: (column: Column) => string,
): Option[] {
  const counts = new Map<string, number>();
  for (const { name } of columns) counts.set(name, (counts.get(name) ?? 0) + 1);
  return columns.map((column) => ({
    value: column.id,
    label: counts.get(column.name) === 1 ? column.name : numbered(column),
  }));
}

function TransformSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="project-data-field">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {options.map((option) => (
          <option
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DatasetTransformPanel({
  locale,
  source,
  stale,
  saving,
  onAdd,
  onCancel,
  renderPreview,
}: {
  locale: string;
  source: Dataset;
  stale: boolean;
  saving: boolean;
  onAdd: (dataset: Dataset) => Promise<MessageKey | null>;
  onCancel: () => void;
  renderPreview: (preview: Preview, revision: number) => ReactNode;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const [title, setTitle] = useState(() =>
    t('data.transform.defaultName', { name: source.title }),
  );
  const [settings, setSettings] = useState<{
    draft: DatasetTransformRecipe;
    revision: number;
  }>({
    draft: {},
    revision: 0,
  });
  const [saveIssue, setSaveIssue] = useState<MessageKey | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => nameInput.current?.focus(), []);

  const { calculation, filter, group, sort } = settings.draft;
  const recipe = useMemo<DatasetTransformRecipe>(() => {
    const activeFilter =
      filter &&
      (filter.operator === 'missing' || filter.operator === 'present'
        ? { fieldId: filter.fieldId, operator: filter.operator }
        : filter);
    return {
      ...(calculation && { calculation }),
      ...(activeFilter && { filter: activeFilter }),
      ...(group && { group }),
      ...(sort && { sort }),
    };
  }, [calculation, filter, group, sort]);
  const configured = !!(calculation || filter || group || sort);
  const calculatedName = t('data.transform.calculatedName');
  const sourceFields = source.fields
    .map(({ id, name, type }, index) => ({
      id,
      name,
      type,
      position: index + 1,
    }))
    .filter(({ type }) => type !== 'json');
  const operandFields = sourceFields.filter(({ type }) => type === 'number');
  const scalarFields = calculation
    ? [
        ...sourceFields,
        {
          id: DATASET_CALCULATED_KEY,
          name: calculation.name.trim() || calculatedName,
          type: 'number' as const,
          position: source.fields.length + 1,
        },
      ]
    : sourceFields;
  const numericFields = scalarFields.filter(({ type }) => type === 'number');
  const filterField = scalarFields.find(({ id }) => id === filter?.fieldId);
  const groupField = scalarFields.find(({ id }) => id === group?.fieldId);
  const valueField = numericFields.find(({ id }) => id === group?.valueFieldId);
  const resultName = group
    ? t(`data.transform.result.${group.operation}`, {
        name: valueField?.name ?? '',
      })
    : '';
  const aggregateName = String(
    group && resultName.length > 4096
      ? t(`data.transform.aggregate.${group.operation}`)
      : resultName,
  );
  const disabled = stale || saving;

  const { preview, previewIssue } = useMemo<{
    preview?: Preview;
    previewIssue?: MessageKey;
  }>(() => {
    if (!configured || stale) return {};
    try {
      return {
        preview: describeDatasetTransform(source, recipe, aggregateName),
      };
    } catch (error) {
      return {
        previewIssue:
          error instanceof DatasetTransformError
            ? `data.transform.error.${error.code}`
            : 'data.error.project',
      };
    }
  }, [source, recipe, aggregateName, stale, configured]);

  const problem = stale
    ? 'data.transform.error.stale'
    : (saveIssue ??
      previewIssue ??
      (preview?.rows.length === 0 ? 'data.transform.error.empty' : null));
  const canSave = !disabled && !!preview?.rows.length && !!title.trim();
  const none = { value: '', label: t('data.transform.none') };
  const numbered = ({ name, position }: Column) =>
    t('data.transform.numberedColumn', { name, number: position });
  const operandOptions = columnOptions(operandFields, numbered);
  const scalarOptions = columnOptions(scalarFields, numbered);
  const sortOptions = groupField
    ? columnOptions(
        [
          { id: groupField.id, name: groupField.name, position: 1 },
          { id: DATASET_AGGREGATE_KEY, name: aggregateName, position: 2 },
        ],
        numbered,
      )
    : scalarOptions;

  function changeRecipe(patch: Partial<DatasetTransformRecipe>) {
    setSettings(({ draft, revision }) => ({
      draft: { ...draft, ...patch },
      revision: revision + 1,
    }));
    setSaveIssue(null);
  }

  function changeCalculationField(fieldId: string) {
    if (fieldId) {
      changeRecipe({
        calculation: {
          name: calculatedName,
          operator: 'add',
          right: constantOperand,
          ...calculation,
          fieldId,
        },
      });
      return;
    }

    const nextGroup =
      group?.fieldId === DATASET_CALCULATED_KEY ? undefined : group;
    changeRecipe({
      calculation: undefined,
      filter: filter?.fieldId === DATASET_CALCULATED_KEY ? undefined : filter,
      group:
        nextGroup?.valueFieldId === DATASET_CALCULATED_KEY
          ? { ...nextGroup, valueFieldId: undefined }
          : nextGroup,
      sort:
        sort?.column === DATASET_CALCULATED_KEY ||
        (sort?.column === DATASET_AGGREGATE_KEY && !nextGroup)
          ? undefined
          : sort,
    });
  }

  async function save() {
    if (!canSave) return;
    setSaveIssue(null);
    try {
      const dataset = createDerivedDataset(source, recipe, {
        title: title.trim(),
        aggregateName,
        makeId: () => crypto.randomUUID(),
      });
      const failure = await onAdd(dataset);
      if (failure) setSaveIssue(failure);
    } catch (error) {
      setSaveIssue(
        error instanceof DatasetTransformError
          ? `data.transform.error.${error.code}`
          : 'data.error.project',
      );
    }
  }

  return (
    <>
      <div className="project-data-body" aria-busy={saving}>
        <p className="project-data-meta">
          {t('data.transform.source', { name: source.title })}
        </p>
        <label className="project-data-field">
          {t('data.name')}
          <input
            type="text"
            ref={nameInput}
            value={title}
            disabled={disabled}
            onChange={(event) => {
              setTitle(event.currentTarget.value);
              setSaveIssue(null);
            }}
          />
        </label>
        {operandOptions.length > 0 && (
          <fieldset
            className="project-data-fields project-data-transform-options"
            disabled={disabled}
          >
            <legend>{t('data.transform.calculation')}</legend>
            <TransformSelect
              label={t('data.transform.firstColumn')}
              value={calculation?.fieldId ?? ''}
              options={[none, ...operandOptions]}
              onChange={changeCalculationField}
            />
            {calculation && (
              <>
                <label className="project-data-field">
                  {t('data.transform.columnName')}
                  <input
                    type="text"
                    value={calculation.name}
                    onChange={(event) =>
                      changeRecipe({
                        calculation: {
                          ...calculation,
                          name: event.currentTarget.value,
                        },
                      })
                    }
                  />
                </label>
                <TransformSelect
                  label={t('data.transform.arithmeticOperation')}
                  value={calculation.operator}
                  options={arithmeticOperators.map((value) => ({
                    value,
                    label: t(`data.transform.arithmetic.${value}`),
                  }))}
                  onChange={(value) => {
                    const operator = arithmeticOperators.find(
                      (option) => option === value,
                    );
                    if (operator)
                      changeRecipe({
                        calculation: { ...calculation, operator },
                      });
                  }}
                />
                <TransformSelect
                  label={t('data.transform.secondOperand')}
                  value={
                    calculation.right.kind === 'field'
                      ? calculation.right.fieldId
                      : 'constant'
                  }
                  options={[
                    ...operandOptions,
                    { value: 'constant', label: t('data.transform.constant') },
                  ]}
                  onChange={(value) =>
                    changeRecipe({
                      calculation: {
                        ...calculation,
                        right:
                          value === 'constant'
                            ? constantOperand
                            : { kind: 'field', fieldId: value },
                      },
                    })
                  }
                />
                {calculation.right.kind === 'constant' && (
                  <label className="project-data-field">
                    {t('data.transform.constantValue')}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={calculation.right.value}
                      onChange={(event) =>
                        changeRecipe({
                          calculation: {
                            ...calculation,
                            right: {
                              kind: 'constant',
                              value: event.currentTarget.value,
                            },
                          },
                        })
                      }
                    />
                  </label>
                )}
              </>
            )}
          </fieldset>
        )}
        <fieldset
          className="project-data-fields project-data-transform-options"
          disabled={disabled}
        >
          <legend>{t('data.transform.filter')}</legend>
          <TransformSelect
            label={t('data.transform.filterField')}
            value={filter?.fieldId ?? ''}
            options={[none, ...scalarOptions]}
            onChange={(fieldId) => {
              const field = scalarFields.find(({ id }) => fieldId === id);
              changeRecipe({
                filter: field
                  ? {
                      fieldId,
                      operator: 'equals',
                      value: field.type === 'boolean' ? 'true' : '',
                    }
                  : undefined,
              });
            }}
          />
          {filter && filterField && (
            <>
              <TransformSelect
                label={t('data.transform.operator')}
                value={filter.operator}
                options={datasetFilterOperators(filterField.type).map(
                  (value) => ({
                    value,
                    label: t(`data.transform.operator.${value}`),
                  }),
                )}
                onChange={(value) => {
                  const operator = datasetFilterOperators(
                    filterField.type,
                  ).find((option) => option === value);
                  if (operator)
                    changeRecipe({ filter: { ...filter, operator } });
                }}
              />
              {filter.operator !== 'missing' &&
                filter.operator !== 'present' &&
                (filterField.type === 'boolean' ? (
                  <TransformSelect
                    label={t('data.transform.value')}
                    value={filter.value ?? 'true'}
                    options={[
                      { value: 'true', label: t('data.cellTrue') },
                      { value: 'false', label: t('data.cellFalse') },
                    ]}
                    onChange={(value) =>
                      changeRecipe({ filter: { ...filter, value } })
                    }
                  />
                ) : (
                  <label className="project-data-field">
                    {t('data.transform.value')}
                    <input
                      type={filterField.type === 'date' ? 'date' : 'text'}
                      inputMode={
                        filterField.type === 'number' ? 'decimal' : undefined
                      }
                      value={filter.value ?? ''}
                      onChange={(event) =>
                        changeRecipe({
                          filter: {
                            ...filter,
                            value: event.currentTarget.value,
                          },
                        })
                      }
                    />
                  </label>
                ))}
            </>
          )}
        </fieldset>
        <fieldset
          className="project-data-fields project-data-transform-options"
          disabled={disabled}
        >
          <legend>{t('data.transform.group')}</legend>
          <TransformSelect
            label={t('data.transform.groupField')}
            value={group?.fieldId ?? ''}
            options={[none, ...scalarOptions]}
            onChange={(fieldId) =>
              changeRecipe({
                group: fieldId
                  ? {
                      fieldId,
                      operation: group?.operation ?? 'count',
                      valueFieldId: group?.valueFieldId,
                    }
                  : undefined,
                sort: undefined,
              })
            }
          />
          {group && (
            <>
              <TransformSelect
                label={t('data.transform.operation')}
                value={group.operation}
                options={aggregations.map((value) => ({
                  value,
                  label: t(`data.transform.aggregate.${value}`),
                  disabled: value !== 'count' && !numericFields.length,
                }))}
                onChange={(value) => {
                  const operation = aggregations.find(
                    (option) => option === value,
                  );
                  if (operation)
                    changeRecipe({
                      group: {
                        fieldId: group.fieldId,
                        operation,
                        valueFieldId:
                          operation === 'count'
                            ? undefined
                            : (group.valueFieldId ?? numericFields[0]?.id),
                      },
                    });
                }}
              />
              {group.operation !== 'count' && (
                <TransformSelect
                  label={t('data.transform.valueField')}
                  value={group.valueFieldId ?? ''}
                  options={[
                    ...(!group.valueFieldId
                      ? [{ ...none, disabled: true }]
                      : []),
                    ...columnOptions(numericFields, numbered),
                  ]}
                  onChange={(valueFieldId) =>
                    changeRecipe({ group: { ...group, valueFieldId } })
                  }
                />
              )}
            </>
          )}
        </fieldset>
        <fieldset
          className="project-data-fields project-data-transform-options"
          disabled={disabled}
        >
          <legend>{t('data.transform.sort')}</legend>
          <TransformSelect
            label={t('data.transform.sortColumn')}
            value={sort?.column ?? ''}
            options={[none, ...sortOptions]}
            onChange={(column) =>
              changeRecipe({
                sort: column
                  ? { column, direction: sort?.direction ?? 'asc' }
                  : undefined,
              })
            }
          />
          {sort && (
            <TransformSelect
              label={t('data.transform.direction')}
              value={sort.direction}
              options={directions.map((value) => ({
                value,
                label: t(`data.transform.direction.${value}`),
              }))}
              onChange={(value) => {
                const direction = directions.find((option) => option === value);
                if (direction) changeRecipe({ sort: { ...sort, direction } });
              }}
            />
          )}
        </fieldset>
        {preview && (
          <>
            {!!preview.zeroDivisions && (
              <p className="project-data-meta" aria-live="polite">
                {t('data.transform.zeroDivisions', {
                  count: preview.zeroDivisions,
                })}
              </p>
            )}
            {group && (
              <p className="project-data-meta" aria-live="polite">
                {t('data.transform.summary', {
                  rows: preview.rows.length,
                  matched: preview.matchedRows,
                })}
              </p>
            )}
            {renderPreview(preview, settings.revision)}
          </>
        )}
      </div>
      {problem && (
        <p className="error project-data-error" role="alert">
          {t(problem)}
        </p>
      )}
      {saving && (
        <p className="project-data-working" role="status">
          {t('project.saving')}
        </p>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          disabled={saving}
          onClick={onCancel}
        >
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!canSave}
          onClick={() => void save()}
        >
          {t('data.transform.save')}
        </button>
      </div>
    </>
  );
}
