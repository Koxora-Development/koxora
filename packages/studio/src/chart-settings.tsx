import { useMemo, useState } from 'react';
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
  type ChartType,
  type Dataset,
} from '@koxora/project';
import { Dialog } from '@koxora/ui';
import './project-data.css';

function eligibleDatasets(datasets: readonly Dataset[]) {
  return datasets.flatMap((dataset) => {
    const { values } = chartFields(dataset, 'histogram');
    if (!values.length) return [];
    const { category } = chartColumns(dataset, 'column');
    const types = chartTypes.filter((type) => {
      if (type === 'histogram') return true;
      if (type === 'scatter') return values.length >= 2;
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
  return { category, categories, value, valueOptions };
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
  const { category, value } = columns;
  if (!value || (!category && type !== 'histogram')) return null;
  const suggestion = (
    category
      ? translate(locale, 'chart.suggestedTitle', {
          category: category.name,
          value: value.name,
        })
      : translate(locale, 'chart.histogramTitle', { value: value.name })
  )
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, MAX_TEXT);
  const settings: ChartSettings = {
    datasetId: selected.dataset.id,
    ...(category ? { categoryFieldId: category.id } : {}),
    valueFieldId: value.id,
    type,
    palette: selection.palette ?? 'studio',
    title: selection.title?.trim() || suggestion,
  };
  return { settings, columns, suggestion };
}

function ChartColumnInputs({
  locale,
  settings,
  columns,
  onSelectCategory,
  onSelectValue,
}: {
  locale: string;
  settings: ChartSettings;
  columns: ReturnType<typeof chartColumns>;
  onSelectCategory: (fieldId: string) => void;
  onSelectValue: (fieldId: string) => void;
}) {
  const { type } = settings;
  const t = (key: MessageKey) => translate(locale, key);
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
        onChange={(event) => onSelectValue(event.currentTarget.value)}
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
          onChange={(event) => onSelectCategory(event.currentTarget.value)}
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
                      categoryFieldId: undefined,
                      valueFieldId: undefined,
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
                    chart.settings.type === 'histogram') && (
                    <ChartColumnInputs
                      locale={locale}
                      settings={chart.settings}
                      columns={chart.columns}
                      onSelectCategory={(categoryFieldId) =>
                        change({ categoryFieldId })
                      }
                      onSelectValue={(valueFieldId) => change({ valueFieldId })}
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
                    categoryFieldId: undefined,
                    valueFieldId: '',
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
            <ChartColumnInputs
              locale={locale}
              settings={chart.settings}
              columns={chart.columns}
              onSelectCategory={(categoryFieldId) =>
                changeBinding({ categoryFieldId })
              }
              onSelectValue={(valueFieldId) => changeBinding({ valueFieldId })}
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
