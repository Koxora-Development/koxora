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
  MAX_RADAR_AXES,
  MIN_RADAR_AXES,
  type ChartBindings,
  type ChartType,
  type Dataset,
  type Field,
} from '@koxora/project';
import { Dialog, Icon } from '@koxora/ui';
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
      if (type === 'histogram') return true;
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
    if (!value || (!category && type !== 'histogram')) return null;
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
        type === 'histogram'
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
  if (type === 'histogram') return valueInput;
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

export function ChartInsertDialog({
  locale,
  datasets,
  onConfirm,
  onClose,
  onOpenProjectData,
}: {
  locale: string;
  datasets: readonly Dataset[];
  onConfirm: (settings: ChartSettings) => boolean;
  onClose: () => void;
  onOpenProjectData: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [selection, setSelection] = useState<Partial<ChartSettings>>({});
  const [failed, setFailed] = useState(false);
  const eligible = useMemo(() => eligibleDatasets(datasets), [datasets]);
  const selected =
    eligible.find(({ dataset }) => dataset.id === selection.datasetId) ??
    eligible[0];
  const chart = resolvedChart(locale, selected, selection);

  function change(patch: Partial<ChartSettings>) {
    setSelection((current) => ({ ...current, ...patch }));
    setFailed(false);
  }

  return (
    <Dialog
      title={t('chart.insertTitle')}
      className="project-data-dialog chart-settings-dialog"
      onCancel={onClose}
    >
      <form
        className="chart-settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!chart) return;
          if (onConfirm(chart.settings)) onClose();
          else setFailed(true);
        }}
      >
        <div className="project-data-body">
          {chart && selected ? (
            <>
              <label className="project-data-field">
                {t('data.selected')}
                <select
                  value={chart.settings.datasetId}
                  onChange={(event) => {
                    const datasetId = event.currentTarget.value;
                    const next = eligible.find(
                      ({ dataset }) => dataset.id === datasetId,
                    );
                    change({
                      datasetId,
                      type: next?.types.includes('scatter')
                        ? selection.type
                        : undefined,
                      ...clearedFieldIds,
                    });
                  }}
                >
                  {eligible.map(({ dataset }) => (
                    <option key={dataset.id} value={dataset.id}>
                      {dataset.title}
                    </option>
                  ))}
                </select>
              </label>
              {selected.types.includes('scatter') && (
                <>
                  <ChartTypeInput
                    locale={locale}
                    type={chart.settings.type}
                    options={selected.types}
                    onChange={(type) =>
                      change({ ...chart.settings, type, title: undefined })
                    }
                  />
                  {(chart.settings.type === 'scatter' ||
                    chart.settings.type === 'histogram' ||
                    chart.settings.type === 'bubble' ||
                    chart.settings.type === 'radar') && (
                    <ChartBindingInputs
                      locale={locale}
                      settings={chart.settings}
                      columns={chart.columns}
                      onChange={change}
                    />
                  )}
                </>
              )}
              <p className="project-data-meta">
                {translate(locale, 'chart.insertSuggestion', {
                  title: chart.settings.title,
                  type: t(`chart.type.${chart.settings.type}`),
                })}
              </p>
            </>
          ) : (
            <p>{t(datasets.length ? 'chart.noFields' : 'data.noDatasets')}</p>
          )}
        </div>
        {failed && (
          <p className="error project-data-error" role="alert">
            {t('chart.error.save')}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>
            {t('project.cancel')}
          </button>
          {chart ? (
            <button type="submit" className="button primary">
              {t('chart.insertConfirm')}
            </button>
          ) : (
            <button
              type="button"
              className="button primary"
              onClick={onOpenProjectData}
            >
              {t('chart.openProjectData')}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function ChartSettingsDialog({
  locale,
  datasets,
  initial,
  onConfirm,
  onClose,
}: {
  locale: string;
  datasets: readonly Dataset[];
  initial: ChartSettings;
  onConfirm: (settings: ChartSettings) => boolean;
  onClose: () => void;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const [selection, setSelection] = useState(initial);
  const [failed, setFailed] = useState(false);
  const eligible = useMemo(() => eligibleDatasets(datasets), [datasets]);
  const selected =
    eligible.find(({ dataset }) => dataset.id === selection.datasetId) ??
    eligible[0];
  const chart = resolvedChart(locale, selected, selection);

  function change(patch: Partial<typeof selection>) {
    setSelection((current) => ({ ...current, ...patch }));
    setFailed(false);
  }

  function changeBinding(patch: Partial<ChartSettings>) {
    if (!chart) return;
    change({
      ...chart.settings,
      title: selection.title,
      ...patch,
    });
  }

  const form = (
    <form
      className="chart-settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!chart) return;
        if (onConfirm(chart.settings)) onClose();
        else setFailed(true);
      }}
    >
      <div className="project-data-body">
        {selected && chart ? (
          <>
            <label className="project-data-field">
              {t('data.selected')}
              <select
                value={selected.dataset.id}
                onChange={(event) =>
                  changeBinding({
                    datasetId: event.currentTarget.value,
                    ...clearedFieldIds,
                  })
                }
              >
                {eligible.map(({ dataset }) => (
                  <option key={dataset.id} value={dataset.id}>
                    {dataset.title}
                  </option>
                ))}
              </select>
            </label>
            <ChartBindingInputs
              locale={locale}
              settings={chart.settings}
              columns={chart.columns}
              onChange={changeBinding}
            />
            <div className="project-data-fields">
              <ChartTypeInput
                locale={locale}
                type={chart.settings.type}
                options={selected.types}
                onChange={(type) => changeBinding({ type })}
              />
              <label className="project-data-field">
                {t('chart.palette')}
                <select
                  value={selection.palette}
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
                  {CHART_PALETTES[selection.palette].map((color) => (
                    <span key={color} style={{ backgroundColor: color }} />
                  ))}
                </span>
              </label>
            </div>
            <label className="project-data-field">
              {t('chart.title')}
              <input
                type="text"
                value={selection.title}
                placeholder={chart.suggestion}
                maxLength={MAX_TEXT}
                onChange={(event) =>
                  change({ title: event.currentTarget.value })
                }
              />
            </label>
            {selected.dataset.rows.length > MAX_CHART_ROWS && (
              <p className="project-data-meta">
                {t('data.chartPreviewRows', {
                  shown: MAX_CHART_ROWS,
                  total: selected.dataset.rows.length,
                })}
              </p>
            )}
          </>
        ) : (
          <p>{t('chart.noFields')}</p>
        )}
      </div>
      {failed && (
        <p className="error project-data-error" role="alert">
          {t('chart.error.save')}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          {t('project.cancel')}
        </button>
        <button type="submit" className="button primary" disabled={!chart}>
          {t('chart.apply')}
        </button>
      </div>
    </form>
  );
  return (
    <Dialog
      title={t('chart.edit')}
      className="project-data-dialog chart-settings-dialog"
      onCancel={onClose}
    >
      {form}
    </Dialog>
  );
}
