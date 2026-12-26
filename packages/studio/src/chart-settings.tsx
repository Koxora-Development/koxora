import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CHART_PALETTES,
  MAX_CHART_ROWS,
  MAX_TEXT,
  chartFields,
  suggestChartType,
  type ChartSettings,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  chartPalettes,
  chartTypes,
  usesSampleColumn,
  MAX_RADAR_AXES,
  MIN_RADAR_AXES,
  type ChartBindings,
  type ChartType,
  type Dataset,
  type Field,
} from '@koxora/project';
import { Dialog, Icon } from '@koxora/ui';
import { ChartInsertPreview } from './chart-insert-preview';
import './project-data.css';

const bubbleRoles = [
  { binding: 'categoryFieldId', label: 'chart.x' },
  { binding: 'valueFieldId', label: 'chart.y' },
  { binding: 'sizeFieldId', label: 'chart.size' },
] as const;
const clearedFieldIds = {
  categoryFieldId: undefined,
  valueFieldId: undefined,
  sizeFieldId: undefined,
  radarFieldIds: undefined,
};

function eligibleDatasets(datasets: readonly Dataset[]) {
  return datasets.flatMap((dataset) => {
    const { values } = chartFields(dataset, 'histogram');
    if (!values.length) return [];
    const { category } = chartColumns(dataset, 'column');
    const types = chartTypes.filter((type) => {
      if (usesSampleColumn(type)) return true;
      if (type === 'scatter') return values.length >= 2;
      if (type === 'bubble') return values.length >= bubbleRoles.length;
      if (type === 'radar') return values.length >= MIN_RADAR_AXES;
      return !!category;
    });
    return [
      {
        dataset,
        types,
        suggestedType: category ? suggestChartType(category) : 'histogram',
      },
    ];
  });
}

function chartColumns(
  dataset: Dataset,
  type: ChartType,
  categoryFieldId?: string,
  valueFieldId?: string,
) {
  const { categories, values } = chartFields(dataset, type);
  const availableCategories = categories.filter(
    (field) => field.id !== valueFieldId,
  );
  const category =
    categories.find((field) => field.id === categoryFieldId) ??
    availableCategories.find((field) => field.type === 'date') ??
    availableCategories.find((field) => field.type === 'string') ??
    availableCategories[0] ??
    categories[0];
  const valueOptions = values.filter((field) => field.id !== category?.id);
  const value =
    valueOptions.find((field) => field.id === valueFieldId) ?? valueOptions[0];
  return { category, categories, value, values, valueOptions };
}

function orderedFields(
  fields: readonly Field[],
  preferred: readonly (string | undefined)[],
  count: number,
) {
  const remaining = new Map(fields.map((field) => [field.id, field]));
  const selected = preferred.slice(0, count).map((id) => {
    const field = id ? remaining.get(id) : undefined;
    if (field) remaining.delete(field.id);
    return field;
  });
  const defaults = remaining.values();
  return Array.from(
    { length: count },
    (_, index) => selected[index] ?? defaults.next().value,
  ).filter((field) => field !== undefined);
}

function suggestedTitle(locale: string, value: Field, category?: Field) {
  return category
    ? translate(locale, 'chart.suggestedTitle', {
        category: category.name,
        value: value.name,
      })
    : translate(locale, 'chart.histogramTitle', { value: value.name });
}

function resolvedChart(
  locale: string,
  selected: ReturnType<typeof eligibleDatasets>[number] | undefined,
  selection: Partial<ChartSettings>,
) {
  if (!selected) return null;
  const type =
    selection.type && selected.types.includes(selection.type)
      ? selection.type
      : selected.suggestedType;
  const columns = chartColumns(
    selected.dataset,
    type,
    selection.categoryFieldId,
    selection.valueFieldId,
  );
  let title = selected.dataset.title;
  let bindings: Omit<ChartBindings, 'datasetId'>;
  if (type === 'bubble') {
    const [x, y, size] = orderedFields(
      columns.values,
      bubbleRoles.map(({ binding }) => selection[binding]),
      bubbleRoles.length,
    );
    if (!x || !y || !size) return null;
    bindings = {
      categoryFieldId: x.id,
      valueFieldId: y.id,
      sizeFieldId: size.id,
    };
    title = suggestedTitle(locale, y, x);
  } else if (type === 'radar') {
    const preferred = selection.radarFieldIds ?? [];
    const count = Math.min(
      columns.values.length,
      MAX_RADAR_AXES,
      Math.max(MIN_RADAR_AXES, preferred.length),
    );
    const axes = orderedFields(columns.values, preferred, count);
    if (axes.length < MIN_RADAR_AXES) return null;
    bindings = { radarFieldIds: axes.map((field) => field.id) };
  } else {
    const { category, value } = columns;
    if (!value || (!category && !usesSampleColumn(type))) return null;
    bindings = {
      ...(category ? { categoryFieldId: category.id } : {}),
      valueFieldId: value.id,
    };
    title = suggestedTitle(locale, value, category);
  }
  const suggestion = title
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, MAX_TEXT);
  const settings: ChartSettings = {
    datasetId: selected.dataset.id,
    ...bindings,
    type,
    palette: selection.palette ?? 'studio',
    title: selection.title?.trim() || suggestion,
  };
  return { settings, columns, suggestion };
}

// Choosing an occupied field swaps its assignment so all roles stay editable
// even when the dataset has exactly as many numeric columns as the chart.
function replaceField<T>(fieldIds: readonly T[], index: number, fieldId: T) {
  return fieldIds.map((id, slot) =>
    slot === index ? fieldId : id === fieldId ? fieldIds[index] : id,
  );
}

function RadarAxisInputs({
  locale,
  fields,
  fieldIds,
  onChange,
}: {
  locale: string;
  fields: readonly Field[];
  fieldIds: readonly string[];
  onChange: (fieldIds: string[]) => void;
}) {
  const axisRefs = useRef<(HTMLSelectElement | null)[]>([]);
  const focusIndex = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusIndex.current === null) return;
    axisRefs.current[focusIndex.current]?.focus();
    focusIndex.current = null;
  }, [fieldIds.length]);
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const addable =
    fieldIds.length < MAX_RADAR_AXES
      ? fields.find((field) => !fieldIds.includes(field.id))
      : undefined;
  return (
    <fieldset className="chart-radar-axes">
      <legend>{t('chart.radarAxes')}</legend>
      <div className="project-data-fields">
        {fieldIds.map((id, index) => {
          const label = { index: index + 1 };
          const remove = t('chart.removeRadarAxis', label);
          return (
            <div className="chart-radar-axis" key={index}>
              <label className="project-data-field">
                {t('chart.radarAxis', label)}
                <select
                  ref={(element) => {
                    axisRefs.current[index] = element;
                  }}
                  value={id}
                  onChange={(event) =>
                    onChange(
                      replaceField(fieldIds, index, event.currentTarget.value),
                    )
                  }
                >
                  {fields.map((field) => (
                    <option key={field.id} value={field.id}>
                      {field.name}
                    </option>
                  ))}
                </select>
              </label>
              {fieldIds.length > MIN_RADAR_AXES && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={remove}
                  title={remove}
                  onClick={() => {
                    focusIndex.current = Math.min(index, fieldIds.length - 2);
                    onChange(fieldIds.filter((_, slot) => slot !== index));
                  }}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="button"
        disabled={!addable}
        onClick={() => {
          if (!addable) return;
          focusIndex.current = fieldIds.length;
          onChange([...fieldIds, addable.id]);
        }}
      >
        {t('chart.addRadarAxis')}
      </button>
    </fieldset>
  );
}

function ChartBindingInputs({
  locale,
  settings,
  columns,
  onChange,
}: {
  locale: string;
  settings: ChartSettings;
  columns: ReturnType<typeof chartColumns>;
  onChange: (patch: Partial<ChartBindings>) => void;
}) {
  const { type } = settings;
  const t = (key: MessageKey) => translate(locale, key);
  if (type === 'radar')
    return (
      <RadarAxisInputs
        locale={locale}
        fields={columns.values}
        fieldIds={settings.radarFieldIds ?? []}
        onChange={(radarFieldIds) => onChange({ radarFieldIds })}
      />
    );
  if (type === 'bubble') {
    const fieldIds = bubbleRoles.map(({ binding }) => settings[binding]);
    return (
      <div className="project-data-fields">
        {bubbleRoles.map(({ binding, label }, index) => (
          <label key={binding} className="project-data-field">
            {t(label)}
            <select
              value={fieldIds[index]}
              onChange={(event) => {
                const [categoryFieldId, valueFieldId, sizeFieldId] =
                  replaceField(fieldIds, index, event.currentTarget.value);
                onChange({ categoryFieldId, valueFieldId, sizeFieldId });
              }}
            >
              {columns.values.map((field) => (
                <option key={field.id} value={field.id}>
                  {field.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    );
  }
  const valueInput = (
    <label className="project-data-field">
      {t(
        usesSampleColumn(type)
          ? 'chart.sample'
          : type === 'scatter'
            ? 'chart.y'
            : 'chart.value',
      )}
      <select
        value={settings.valueFieldId}
        onChange={(event) =>
          onChange({ valueFieldId: event.currentTarget.value })
        }
      >
        {columns.valueOptions.map((field) => (
          <option key={field.id} value={field.id}>
            {field.name}
          </option>
        ))}
      </select>
    </label>
  );
  if (usesSampleColumn(type)) return valueInput;
  return (
    <div className="project-data-fields">
      <label className="project-data-field">
        {t(type === 'scatter' ? 'chart.x' : 'chart.category')}
        <select
          value={settings.categoryFieldId}
          onChange={(event) =>
            onChange({ categoryFieldId: event.currentTarget.value })
          }
        >
          {columns.categories.map((field) => (
            <option key={field.id} value={field.id}>
              {field.name}
            </option>
          ))}
        </select>
      </label>
      {valueInput}
    </div>
  );
}

function ChartTypeInput({
  locale,
  type,
  options,
  onChange,
}: {
  locale: string;
  type: ChartType;
  options: readonly ChartType[];
  onChange: (type: ChartType) => void;
}) {
  return (
    <label className="project-data-field">
      {translate(locale, 'chart.type')}
      <select
        value={type}
        onChange={(event) => onChange(event.currentTarget.value as ChartType)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {translate(locale, `chart.type.${option}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

type ChartDialogProps = {
  locale: string;
  datasets: readonly Dataset[];
  onConfirm: (settings: ChartSettings) => boolean;
  onClose: () => void;
};

export function ChartInsertDialog(
  props: ChartDialogProps & { onOpenProjectData: () => void },
) {
  return (
    <Dialog
      title={translate(props.locale, 'chart.insertTitle')}
      className="project-data-dialog chart-settings-dialog chart-insert-dialog"
      onCancel={props.onClose}
    >
      <ChartForm {...props} />
    </Dialog>
  );
}

export function ChartSettingsDialog(
  props: ChartDialogProps & { initial: ChartSettings },
) {
  return (
    <Dialog
      title={translate(props.locale, 'chart.edit')}
      className="project-data-dialog chart-settings-dialog"
      onCancel={props.onClose}
    >
      <ChartForm {...props} />
    </Dialog>
  );
}

function ChartForm({
  locale,
  datasets,
  initial,
  onConfirm,
  onClose,
  onOpenProjectData,
}: ChartDialogProps & {
  initial?: ChartSettings;
  onOpenProjectData?: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const [selection, setSelection] = useState<Partial<ChartSettings>>(
    initial ?? {},
  );
  const [failed, setFailed] = useState(false);
  const eligible = useMemo(() => eligibleDatasets(datasets), [datasets]);
  const selected =
    eligible.find(({ dataset }) => dataset.id === selection.datasetId) ??
    eligible[0];
  const chart = resolvedChart(locale, selected, selection);

  function change(patch: Partial<ChartSettings>) {
    // Keep only the active field roles. Suggested types and titles stay automatic
    // until the user chooses their own.
    setSelection({
      ...chart?.settings,
      type: selection.type,
      title: selection.title,
      ...patch,
    });
    setFailed(false);
  }

  function changeDataset(datasetId: string) {
    const next = eligible.find(({ dataset }) => dataset.id === datasetId);
    change({
      datasetId,
      type:
        selection.type && next?.types.includes(selection.type)
          ? selection.type
          : undefined,
      ...clearedFieldIds,
    });
  }

  const controls =
    chart && selected ? (
      <>
        <label className="project-data-field">
          {t('data.selected')}
          <select
            value={selected.dataset.id}
            onChange={(event) => changeDataset(event.currentTarget.value)}
          >
            {eligible.map(({ dataset }) => (
              <option key={dataset.id} value={dataset.id}>
                {dataset.title}
              </option>
            ))}
          </select>
        </label>
        <div className="project-data-fields">
          <ChartTypeInput
            locale={locale}
            type={chart.settings.type}
            options={selected.types}
            onChange={(type) => change({ type })}
          />
          <label className="project-data-field">
            {t('chart.palette')}
            <select
              value={chart.settings.palette}
              onChange={(event) =>
                change({
                  palette: event.currentTarget
                    .value as ChartSettings['palette'],
                })
              }
            >
              {chartPalettes.map((palette) => (
                <option key={palette} value={palette}>
                  {t(`chart.palette.${palette}`)}
                </option>
              ))}
            </select>
            <span className="chart-palette-preview" aria-hidden="true">
              {CHART_PALETTES[chart.settings.palette].map((color) => (
                <span key={color} style={{ backgroundColor: color }} />
              ))}
            </span>
          </label>
        </div>
        <ChartBindingInputs
          locale={locale}
          settings={chart.settings}
          columns={chart.columns}
          onChange={change}
        />
        <label className="project-data-field">
          {t('chart.title')}
          <input
            type="text"
            value={selection.title ?? ''}
            placeholder={chart.suggestion}
            maxLength={MAX_TEXT}
            onChange={(event) => change({ title: event.currentTarget.value })}
          />
        </label>
        {!initial && (
          <p className="project-data-meta">
            {t('chart.insertSuggestion', {
              title: chart.settings.title,
              type: t(`chart.type.${chart.settings.type}`),
            })}
          </p>
        )}
        {initial && selected.dataset.rows.length > MAX_CHART_ROWS && (
          <p className="project-data-meta">
            {t('data.chartPreviewRows', {
              shown: MAX_CHART_ROWS,
              total: selected.dataset.rows.length,
            })}
          </p>
        )}
      </>
    ) : (
      <p>{t(datasets.length ? 'chart.noFields' : 'data.noDatasets')}</p>
    );

  return (
    <form
      className="chart-settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!chart) return;
        if (onConfirm(chart.settings)) onClose();
        else setFailed(true);
      }}
    >
      {!initial && chart && selected ? (
        <div className="project-data-body chart-insert-body">
          <div className="chart-insert-controls">{controls}</div>
          <ChartInsertPreview
            locale={locale}
            dataset={selected.dataset}
            settings={chart.settings}
          />
        </div>
      ) : (
        <div className="project-data-body">{controls}</div>
      )}
      {failed && (
        <p className="error project-data-error" role="alert">
          {t('chart.error.save')}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          {t('project.cancel')}
        </button>
        {!chart && onOpenProjectData ? (
          <button
            type="button"
            className="button primary"
            onClick={onOpenProjectData}
          >
            {t('chart.openProjectData')}
          </button>
        ) : (
          <button type="submit" className="button primary" disabled={!chart}>
            {t(initial ? 'chart.apply' : 'chart.insertConfirm')}
          </button>
        )}
      </div>
    </form>
  );
}
