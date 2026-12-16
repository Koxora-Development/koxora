import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createDerivedDataset,
  DATASET_AGGREGATE_KEY,
  datasetCalculations,
  datasetExpressionFieldReference,
  datasetFilterOperators,
  DatasetExpressionError,
  DatasetTransformError,
  describeDatasetTransform,
  formatDatasetExpression,
  MAX_DATASET_TRANSFORM_COLUMNS,
  parseDatasetExpression,
  type DatasetArithmeticOperator,
  type DatasetCalculatedColumn,
  type DatasetCalculationOperand,
  type DatasetExpressionField,
  type DatasetTransformRecipe,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Dataset } from '@koxora/project';

type Preview = ReturnType<typeof describeDatasetTransform>;
type Option = { value: string; label: string; disabled?: boolean };
type Column = DatasetExpressionField;
type FormulaDraft = Extract<
  DatasetCalculatedColumn,
  { expression: unknown }
> & {
  formulaInput?: {
    text: string;
    fields: readonly Column[];
    issue: MessageKey | null;
  };
};
type CalculationDraft =
  | Extract<DatasetCalculatedColumn, { operator: DatasetArithmeticOperator }>
  | FormulaDraft;
type TransformDraft = Pick<
  DatasetTransformRecipe,
  'filter' | 'group' | 'sort'
> & {
  calculations: readonly CalculationDraft[];
};
const aggregations = ['count', 'sum', 'mean'] as const;
const arithmeticOperators: readonly DatasetArithmeticOperator[] = [
  'add',
  'subtract',
  'multiply',
  'divide',
];
const constantOperand = { kind: 'constant', value: '0' } as const;
const missingOperand = { kind: 'field', fieldId: '' } as const;
const calculationKeys = Array.from(
  { length: MAX_DATASET_TRANSFORM_COLUMNS },
  (_, index) => `calculated:${index + 1}`,
);
const directions = ['asc', 'desc'] as const;

function missingOperands(
  left: DatasetCalculationOperand,
  right: DatasetCalculationOperand,
) {
  return (
    (left.kind === 'field' && !left.fieldId) ||
    (right.kind === 'field' && !right.fieldId)
  );
}

function calculationIssue(
  calculations: readonly CalculationDraft[],
): MessageKey | null {
  for (const calculation of calculations) {
    if ('expression' in calculation) {
      if (calculation.formulaInput?.issue)
        return calculation.formulaInput.issue;
      if (!calculation.expression.length)
        return 'data.transform.error.expressionSyntax';
    } else if (missingOperands(calculation.left, calculation.right)) {
      return 'data.transform.error.operand';
    }
  }
  return null;
}

function matchingFields(
  previous: readonly Column[],
  current: readonly Column[],
) {
  return (
    previous.length === current.length &&
    previous.every(
      ({ id, name, position }, index) =>
        id === current[index].id &&
        name === current[index].name &&
        position === current[index].position,
    )
  );
}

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
  unavailableLabel,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly Option[];
  unavailableLabel?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="project-data-field">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {unavailableLabel &&
          !options.some((option) => option.value === value) && (
            <option value={value} disabled>
              {unavailableLabel}
            </option>
          )}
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

function CalculationOperandEditor({
  label,
  valueLabel,
  operand,
  options,
  none,
  unavailableLabel,
  onChange,
}: {
  label: string;
  valueLabel: string;
  operand: DatasetCalculationOperand;
  options: readonly Option[];
  none: Option;
  unavailableLabel: string;
  onChange: (operand: DatasetCalculationOperand) => void;
}) {
  const value = operand.kind === 'field' ? operand.fieldId : 'constant';
  return (
    <>
      <TransformSelect
        label={label}
        value={value}
        options={value ? options : [{ ...none, disabled: true }, ...options]}
        unavailableLabel={unavailableLabel}
        onChange={(fieldId) =>
          onChange(
            fieldId === 'constant'
              ? constantOperand
              : { kind: 'field', fieldId },
          )
        }
      />
      {operand.kind === 'constant' && (
        <label className="project-data-field">
          {valueLabel}
          <input
            type="text"
            inputMode="decimal"
            value={operand.value}
            onChange={(event) =>
              onChange({ kind: 'constant', value: event.currentTarget.value })
            }
          />
        </label>
      )}
    </>
  );
}

function CalculationFormulaEditor({
  calculation,
  fields,
  fieldOptions,
  label,
  help,
  insertionLabel,
  none,
  onChange,
}: {
  calculation: FormulaDraft;
  fields: readonly Column[];
  fieldOptions: readonly Option[];
  label: string;
  help: string;
  insertionLabel: string;
  none: Option;
  onChange: (calculation: FormulaDraft) => void;
}) {
  const { key, name, expression, formulaInput } = calculation;
  const inputRef = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const inputId = useId();
  const helpId = `${inputId}-help`;
  const text =
    formulaInput && matchingFields(formulaInput.fields, fields)
      ? formulaInput.text
      : expression.length
        ? formatDatasetExpression(expression, fields)
        : '';
  const missingReference = expression.some(
    (token) =>
      token.kind === 'field' && !fields.some(({ id }) => id === token.fieldId),
  );

  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  });

  function changeFormula(input: string) {
    try {
      onChange({
        key,
        name,
        expression: parseDatasetExpression(input, fields),
        formulaInput: { text: input, fields, issue: null },
      });
    } catch (error) {
      const issue =
        error instanceof DatasetExpressionError
          ? (`data.transform.error.${error.code}` as const)
          : 'data.error.project';
      onChange({
        key,
        name,
        expression: [],
        formulaInput: { text: input, fields, issue },
      });
    }
  }

  function insertReference(id: string) {
    const field = fields.find((column) => column.id === id);
    if (!field) return;
    const reference = datasetExpressionFieldReference(field, fields);
    const start = inputRef.current?.selectionStart ?? text.length;
    const end = inputRef.current?.selectionEnd ?? start;
    nextCaret.current = start + reference.length;
    changeFormula(text.slice(0, start) + reference + text.slice(end));
  }

  return (
    <>
      <div className="project-data-field">
        <label htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
          type="text"
          ref={inputRef}
          value={text}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={helpId}
          aria-invalid={Boolean(formulaInput?.issue || missingReference)}
          onChange={(event) => changeFormula(event.currentTarget.value)}
        />
        <span id={helpId} className="project-data-meta">
          {help}
        </span>
      </div>
      {fieldOptions.length > 0 && (
        <TransformSelect
          label={insertionLabel}
          value=""
          options={[{ ...none, disabled: true }, ...fieldOptions]}
          onChange={insertReference}
        />
      )}
    </>
  );
}

export function DatasetTransformPanel({
  locale,
  source,
  initialRecipe,
  stale,
  saving,
  onAdd,
  onCancel,
  renderPreview,
}: {
  locale: string;
  source: Dataset;
  initialRecipe?: DatasetTransformRecipe;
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
    draft: TransformDraft;
    revision: number;
  }>(() => ({
    draft: {
      calculations: datasetCalculations(initialRecipe ?? {}),
      filter: initialRecipe?.filter,
      group: initialRecipe?.group,
      sort: initialRecipe?.sort,
    },
    revision: 0,
  }));
  const [saveIssue, setSaveIssue] = useState<MessageKey | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const latestCalculationInput = useRef<HTMLInputElement>(null);
  const addCalculationButton = useRef<HTMLButtonElement>(null);
  const calculationFocus = useRef<'added' | 'removed' | null>(null);
  useLayoutEffect(() => nameInput.current?.focus(), []);

  const { calculations, filter, group, sort } = settings.draft;
  useLayoutEffect(() => {
    if (calculationFocus.current === 'added')
      latestCalculationInput.current?.focus();
    if (calculationFocus.current === 'removed')
      addCalculationButton.current?.focus();
    calculationFocus.current = null;
  }, [calculations.length]);

  const recipe = useMemo<DatasetTransformRecipe>(() => {
    const activeFilter =
      filter &&
      (filter.operator === 'missing' || filter.operator === 'present'
        ? { fieldId: filter.fieldId, operator: filter.operator }
        : filter);
    return {
      ...(calculations.length > 0 && {
        calculations: calculations.map((calculation) =>
          'expression' in calculation
            ? {
                key: calculation.key,
                name: calculation.name,
                expression: calculation.expression,
              }
            : calculation,
        ),
      }),
      ...(activeFilter && { filter: activeFilter }),
      ...(group && { group }),
      ...(sort && { sort }),
    };
  }, [calculations, filter, group, sort]);
  const configured = !!(calculations.length || filter || group || sort);
  const draftIssue = calculationIssue(calculations);
  const calculatedName = t('data.transform.calculatedName');
  const sourceFields = source.fields
    .map(({ id, name, type }, index) => ({
      id,
      name,
      type,
      position: index + 1,
    }))
    .filter(({ type }) => type !== 'json');
  const sourceNumericFields = sourceFields.filter(
    ({ type }) => type === 'number',
  );
  const calculatedFields = calculations.map(({ key, name }, index) => ({
    id: key,
    name: name.trim() || calculatedName,
    type: 'number' as const,
    position: source.fields.length + index + 1,
  }));
  const scalarFields = [...sourceFields, ...calculatedFields];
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
    if (draftIssue) return { previewIssue: draftIssue };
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
  }, [source, recipe, aggregateName, stale, configured, draftIssue]);

  const problem = stale
    ? 'data.transform.error.stale'
    : (saveIssue ??
      previewIssue ??
      (preview?.rows.length === 0 ? 'data.transform.error.empty' : null));
  const canSave = !disabled && !!preview?.rows.length && !!title.trim();
  const none = { value: '', label: t('data.transform.none') };
  const unavailableLabel = t('data.transform.unavailableChoice');
  const numbered = ({ name, position }: Column) =>
    t('data.transform.numberedColumn', { name, number: position });
  const constant = { value: 'constant', label: t('data.transform.constant') };
  const usedKeys = new Set(calculations.map(({ key }) => key));
  const nextCalculationKey = calculationKeys.find((key) => !usedKeys.has(key));
  const atColumnLimit =
    source.fields.length + calculations.length >= MAX_DATASET_TRANSFORM_COLUMNS;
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

  function changeRecipe(patch: Partial<TransformDraft>) {
    setSettings(({ draft, revision }) => ({
      draft: { ...draft, ...patch },
      revision: revision + 1,
    }));
    setSaveIssue(null);
  }

  function addCalculation() {
    if (!nextCalculationKey || atColumnLimit) return;
    calculationFocus.current = 'added';
    const number = calculations.length + 1;
    changeRecipe({
      calculations: [
        ...calculations,
        {
          key: nextCalculationKey,
          name: number === 1 ? calculatedName : `${calculatedName} ${number}`,
          operator: 'add',
          left: missingOperand,
          right: constantOperand,
        },
      ],
    });
  }

  function updateCalculation(calculation: CalculationDraft) {
    changeRecipe({
      calculations: calculations.map((current) =>
        current.key === calculation.key ? calculation : current,
      ),
    });
  }

  function changeCalculationOperation(
    calculation: CalculationDraft,
    value: string,
  ) {
    const { key, name } = calculation;
    if (value === 'expression') {
      if ('expression' in calculation) return;
      const { left, right, operator } = calculation;
      updateCalculation({
        key,
        name,
        expression: missingOperands(left, right)
          ? []
          : [left, right, { kind: 'operator', operator }],
      });
      return;
    }
    const operator = arithmeticOperators.find((option) => option === value);
    if (!operator) return;
    if ('expression' in calculation) {
      const [left, right, operation] = calculation.expression;
      if (
        calculation.expression.length === 3 &&
        left.kind !== 'operator' &&
        right.kind !== 'operator' &&
        operation.kind === 'operator'
      ) {
        updateCalculation({ key, name, operator, left, right });
      } else {
        updateCalculation({
          key,
          name,
          operator,
          left: missingOperand,
          right: constantOperand,
        });
      }
    } else {
      updateCalculation({ ...calculation, operator });
    }
  }

  function removeCalculation(key: string) {
    const clearOperand = (operand: DatasetCalculationOperand) =>
      operand.kind === 'field' && operand.fieldId === key
        ? missingOperand
        : operand;
    const nextGroup = group?.fieldId === key ? undefined : group;
    const measureRemoved = nextGroup?.valueFieldId === key;
    calculationFocus.current = 'removed';
    changeRecipe({
      calculations: calculations
        .filter((calculation) => calculation.key !== key)
        .map((calculation) =>
          'expression' in calculation
            ? calculation
            : {
                ...calculation,
                left: clearOperand(calculation.left),
                right: clearOperand(calculation.right),
              },
        ),
      filter: filter?.fieldId === key ? undefined : filter,
      group:
        nextGroup && measureRemoved
          ? { ...nextGroup, valueFieldId: undefined }
          : nextGroup,
      sort:
        sort?.column === key ||
        (sort?.column === DATASET_AGGREGATE_KEY &&
          (!nextGroup || measureRemoved))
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
        {calculations.map((calculation, index) => {
          const eligibleFields = [
            ...sourceNumericFields,
            ...calculatedFields.slice(0, index),
          ];
          const fieldOptions = columnOptions(eligibleFields, numbered);
          const operandOptions = [...fieldOptions, constant];
          return (
            <fieldset
              key={calculation.key}
              className="project-data-fields project-data-transform-options"
              disabled={disabled}
            >
              <legend>
                {t('data.transform.calculationNumber', { number: index + 1 })}
              </legend>
              <label className="project-data-field">
                {t('data.transform.columnName')}
                <input
                  type="text"
                  ref={
                    index === calculations.length - 1
                      ? latestCalculationInput
                      : undefined
                  }
                  value={calculation.name}
                  onChange={(event) =>
                    updateCalculation({
                      ...calculation,
                      name: event.currentTarget.value,
                    })
                  }
                />
              </label>
              {'operator' in calculation && (
                <CalculationOperandEditor
                  label={t('data.transform.firstOperand')}
                  valueLabel={t('data.transform.firstConstantValue')}
                  operand={calculation.left}
                  options={operandOptions}
                  none={none}
                  unavailableLabel={unavailableLabel}
                  onChange={(left) =>
                    updateCalculation({ ...calculation, left })
                  }
                />
              )}
              <TransformSelect
                label={t('data.transform.arithmeticOperation')}
                value={
                  'operator' in calculation
                    ? calculation.operator
                    : 'expression'
                }
                options={[
                  ...arithmeticOperators.map((value) => ({
                    value,
                    label: t(`data.transform.arithmetic.${value}`),
                  })),
                  { value: 'expression', label: t('data.transform.formula') },
                ]}
                onChange={(value) =>
                  changeCalculationOperation(calculation, value)
                }
              />
              {'expression' in calculation ? (
                <CalculationFormulaEditor
                  calculation={calculation}
                  fields={eligibleFields}
                  fieldOptions={fieldOptions}
                  label={t('data.transform.formula')}
                  help={t('data.transform.formulaHelp')}
                  insertionLabel={t('data.transform.insertFormulaColumn')}
                  none={none}
                  onChange={updateCalculation}
                />
              ) : (
                <CalculationOperandEditor
                  label={t('data.transform.secondOperand')}
                  valueLabel={t('data.transform.secondConstantValue')}
                  operand={calculation.right}
                  options={operandOptions}
                  none={none}
                  unavailableLabel={unavailableLabel}
                  onChange={(right) =>
                    updateCalculation({ ...calculation, right })
                  }
                />
              )}
              <div className="project-data-cell-actions">
                <button
                  type="button"
                  className="button"
                  aria-label={t('data.transform.removeCalculation', {
                    name: calculatedFields[index].name,
                  })}
                  onClick={() => removeCalculation(calculation.key)}
                >
                  {t('data.transform.removeCalculationButton')}
                </button>
              </div>
            </fieldset>
          );
        })}
        <div className="project-data-cell-actions">
          <button
            type="button"
            className="button"
            ref={addCalculationButton}
            disabled={disabled || atColumnLimit || !nextCalculationKey}
            onClick={addCalculation}
          >
            {t('data.transform.addCalculation')}
          </button>
          {atColumnLimit && (
            <span className="project-data-meta">
              {t('data.transform.calculationColumnLimit', {
                count: MAX_DATASET_TRANSFORM_COLUMNS,
              })}
            </span>
          )}
        </div>
        <fieldset
          className="project-data-fields project-data-transform-options"
          disabled={disabled}
        >
          <legend>{t('data.transform.filter')}</legend>
          <TransformSelect
            label={t('data.transform.filterField')}
            value={filter?.fieldId ?? ''}
            options={[none, ...scalarOptions]}
            unavailableLabel={unavailableLabel}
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
                unavailableLabel={unavailableLabel}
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
                    unavailableLabel={unavailableLabel}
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
            unavailableLabel={unavailableLabel}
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
                  unavailableLabel={unavailableLabel}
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
            unavailableLabel={unavailableLabel}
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
