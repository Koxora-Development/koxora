import {
  isChartCategoryField,
  usesSampleColumn,
  MAX_RADAR_AXES,
  MIN_RADAR_AXES,
  readChartBindings,
  readChartConfig,
  type ChartBindings,
  type ChartConfig,
  type ChartPalette,
  type ChartType,
  type Dataset,
  type Field,
  type Json,
  type Node,
} from '@koxora/project';

export const MAX_CHART_ROWS = 100;
export const MAX_RADAR_SERIES = 6;
const MAX_CATEGORY_LABEL_LENGTH = 256;
const MAX_PIE_SLICES = 6;
const MAX_HISTOGRAM_BINS = 10;

export const CHART_PALETTES: Readonly<Record<ChartPalette, readonly string[]>> =
  {
    studio: ['#6d28d9', '#2563eb', '#0f766e', '#be185d', '#4338ca', '#15803d'],
    ocean: ['#0369a1', '#0f766e', '#1d4ed8', '#0e7490', '#166534', '#3730a3'],
    warm: ['#c2410c', '#be123c', '#a16207', '#9d174d', '#b45309', '#9f1239'],
  };

export interface ChartSettings extends ChartConfig, ChartBindings {
  title: string;
}

interface PieSlice {
  label: string;
  share: number;
  grouped?: true;
}

interface ScatterPoint {
  x: number;
  y: number;
  rowIndex: number;
}

interface BubblePoint extends ScatterPoint {
  size: number;
}

interface RadarSeries {
  rowIndex: number;
  values: number[];
}

interface HistogramBin {
  lower: number;
  upper: number;
  count: number;
}

// Inclusive sample quartiles at ranks (n - 1) * p. The ends of the
// whiskers are observed extremes, including any unusual observations.
function fiveNumbers(values: number[]) {
  if (!values.length) return undefined;
  const sorted = values.sort((a, b) => a - b);
  function percentile(p: number) {
    const rank = (sorted.length - 1) * p;
    const i = Math.floor(rank);
    const a = sorted[i],
      b = sorted[Math.ceil(rank)],
      t = rank - i;
    if (a === b) return a;
    // Only the quarter ranks are needed. Average before dividing where
    // possible to keep cancellation accurate and retain subnormal values.
    const mean = (x: number, y: number) =>
      Number.isFinite(x + y) ? (x + y) / 2 : x / 2 + y / 2;
    if (t !== 0.5 && (a >= 0 || b <= 0)) return a + (b - a) * t;
    const middle = mean(a, b);
    return t === 0.5 ? middle : mean(t < 0.5 ? a : b, middle);
  }
  return {
    count: sorted.length,
    min: sorted[0],
    q1: percentile(0.25),
    median: percentile(0.5),
    q3: percentile(0.75),
    max: sorted[sorted.length - 1],
  };
}

export type PieChartData =
  { status: 'negative' | 'empty' } | { status: 'ready'; slices: PieSlice[] };

export interface DataChart extends ChartConfig {
  title: string;
  categoryLabel: string;
  valueLabel: string;
  points: { label: string; value: number | null }[];
  rowCount: number;
  pie?: PieChartData;
  scatter?: ScatterPoint[];
  histogram?: HistogramBin[];
  box?: ReturnType<typeof fiveNumbers>;
  bubble?: { sizeLabel: string; points: BubblePoint[]; omittedRows: number };
  radar?: {
    axes: string[];
    series: RadarSeries[];
    omittedRows: number;
    completeRows: number;
  };
}

export function readChartSettings(node: Node): ChartSettings | null {
  const config = readChartConfig(node);
  const title = node.content.text;
  if (!config || typeof title !== 'string') return null;
  const bindings = readChartBindings(node);
  return bindings ? { ...config, ...bindings, title } : null;
}

export function chartFields(
  dataset: Dataset,
  type?: ChartType,
): {
  categories: Field[];
  values: Field[];
} {
  const categories = dataset.fields.filter((field) =>
    isChartCategoryField(field),
  );
  const values = categories.filter((field) => field.type === 'number');
  if (usesSampleColumn(type)) return { categories: [], values };
  if (type === 'radar')
    return {
      categories: [],
      values: values.length >= MIN_RADAR_AXES ? values : [],
    };
  if (type === 'scatter' || type === 'bubble')
    return values.length >= (type === 'bubble' ? 3 : 2)
      ? { categories: values, values }
      : { categories: [], values: [] };
  if (categories.length < 2 || values.length === 0)
    return { categories: [], values: [] };
  return {
    categories:
      values.length === 1
        ? categories.filter((field) => field.id !== values[0].id)
        : categories,
    values,
  };
}

export function suggestChartType(category: Field): ChartType {
  return category.type === 'date' || category.type === 'number'
    ? 'line'
    : 'column';
}

function categoryLabel(value: Json): string {
  if (typeof value === 'string') {
    if (value.length <= MAX_CATEGORY_LABEL_LENGTH) return value;
    const prefix = Array.from(value.slice(0, MAX_CATEGORY_LABEL_LENGTH))
      .slice(0, -1)
      .join('');
    return `${prefix}…`;
  }
  return typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
    ? String(value)
    : '';
}

interface ChartRow {
  category: Json;
  value: number | null;
}

function numericValue(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function binSamples(samples: number[]): HistogramBin[] {
  if (samples.length === 0) return [];
  const minimum = Math.min(...samples);
  const maximum = Math.max(...samples);
  const range = maximum - minimum;
  const binCount = Math.min(
    MAX_HISTOGRAM_BINS,
    Math.ceil(Math.sqrt(samples.length)),
  );
  const bins: HistogramBin[] = [];
  let lower = minimum;
  for (let index = 1; index < binCount; index++) {
    const fraction = index / binCount;
    const upper = Number.isFinite(range)
      ? minimum + range * fraction
      : minimum * (1 - fraction) + maximum * fraction;
    // Near adjacent representable values, intermediate bounds can round to an endpoint.
    if (upper > lower && upper < maximum) {
      bins.push({ lower, upper, count: 0 });
      lower = upper;
    }
  }
  bins.push({ lower, upper: maximum, count: 0 });
  for (const sample of samples) {
    const index = bins.findIndex(({ upper }) => sample < upper);
    // Intervals are half-open, apart from the last interval's inclusive maximum.
    bins[index === -1 ? bins.length - 1 : index].count++;
  }
  return bins;
}

function buildPieChart(rows: ChartRow[]): PieChartData {
  let maximum = 0;
  for (const { value } of rows) {
    if (value === null) continue;
    if (value < 0) return { status: 'negative' };
    maximum = Math.max(maximum, value);
  }
  if (maximum === 0) return { status: 'empty' };

  // Sum unscaled values unless scaling is needed to avoid overflow.
  const divisor = maximum > Number.MAX_VALUE / (rows.length + 1) ? maximum : 1;
  const weights = new Map<Json, number>();
  for (const { category, value } of rows) {
    if (value === null || value === 0) continue;
    weights.set(category, (weights.get(category) ?? 0) + value / divisor);
  }
  // Stable sort preserves source order for categories with equal weights.
  const ranked = [...weights].sort(([, first], [, second]) => second - first);
  const total = ranked.reduce((sum, [, weight]) => sum + weight, 0);
  const shown =
    ranked.length > MAX_PIE_SLICES ? MAX_PIE_SLICES - 1 : ranked.length;
  const slices: PieSlice[] = ranked
    .slice(0, shown)
    .map(([category, weight]) => ({
      label: categoryLabel(category),
      share: weight / total,
    }));
  if (shown < ranked.length) {
    const remainder = ranked
      .slice(shown)
      .reduce((sum, [, weight]) => sum + weight, 0);
    slices.push({ label: '', share: remainder / total, grouped: true });
  }
  return { status: 'ready', slices };
}

function buildRadarChart(
  fields: readonly Field[],
  rows: Dataset['rows'],
): NonNullable<DataChart['radar']> {
  const series: RadarSeries[] = [];
  let completeRows = 0;
  for (const [rowIndex, row] of rows.entries()) {
    const values = fields.map(({ id }) => numericValue(row[id]));
    if (
      !values.every((value) => value !== null) ||
      values.some((value) => value < 0)
    )
      continue;
    completeRows++;
    if (series.length < MAX_RADAR_SERIES) series.push({ rowIndex, values });
  }
  return {
    axes: fields.map(({ name }) => categoryLabel(name)),
    series,
    omittedRows: rows.length - completeRows,
    completeRows,
  };
}

/** The saved chart holds field references; visible rows always come from the dataset. */
export function buildDataChart(
  node: Node,
  datasets: readonly Dataset[],
): DataChart | null {
  const settings = readChartSettings(node);
  if (!settings) return null;
  const dataset = datasets.find(({ id }) => id === settings.datasetId);
  return dataset ? buildChartForDataset(settings, dataset) : null;
}

/** Project the same bounded data for a saved chart or a draft preview. */
export function buildChartForDataset(
  settings: ChartSettings,
  dataset: Dataset,
): DataChart | null {
  if (settings.datasetId !== dataset.id) return null;
  const sourceRows = dataset.rows.slice(0, MAX_CHART_ROWS);
  const base = {
    type: settings.type,
    palette: settings.palette,
    title: settings.title,
    rowCount: dataset.rows.length,
  };

  if (settings.type === 'radar') {
    const fields = settings.radarFieldIds?.map((fieldId) =>
      dataset.fields.find(({ id }) => id === fieldId),
    );
    if (
      !fields ||
      fields.length < MIN_RADAR_AXES ||
      fields.length > MAX_RADAR_AXES ||
      !fields.every((field): field is Field => field?.type === 'number')
    )
      return null;
    return {
      ...base,
      categoryLabel: '',
      valueLabel: '',
      points: [],
      radar: buildRadarChart(fields, sourceRows),
    };
  }

  const value = dataset.fields.find(({ id }) => id === settings.valueFieldId);
  if (value?.type !== 'number') return null;
  if (usesSampleColumn(settings.type)) {
    const samples = sourceRows
      .map((row) => numericValue(row[value.id]))
      .filter((sample) => sample !== null);
    return {
      ...base,
      categoryLabel: value.name,
      valueLabel: '',
      points: [],
      ...(settings.type === 'box'
        ? { box: fiveNumbers(samples) }
        : { histogram: binSamples(samples) }),
    };
  }

  const category = dataset.fields.find(
    ({ id }) => id === settings.categoryFieldId,
  );
  if (!category || !isChartCategoryField(category, settings.type)) return null;
  if (settings.type === 'bubble') {
    const size = dataset.fields.find(({ id }) => id === settings.sizeFieldId);
    if (size?.type !== 'number') return null;
    const points: BubblePoint[] = [];
    for (const [rowIndex, row] of sourceRows.entries()) {
      const x = numericValue(row[category.id]);
      const y = numericValue(row[value.id]);
      const weight = numericValue(row[size.id]);
      if (x !== null && y !== null && weight !== null && weight > 0)
        points.push({ x, y, size: weight, rowIndex });
    }
    return {
      ...base,
      categoryLabel: categoryLabel(category.name),
      valueLabel: categoryLabel(value.name),
      points: [],
      bubble: {
        sizeLabel: categoryLabel(size.name),
        points,
        omittedRows: sourceRows.length - points.length,
      },
    };
  }
  if (settings.type === 'scatter') {
    const scatter: ScatterPoint[] = [];
    for (const [rowIndex, row] of sourceRows.entries()) {
      const x = numericValue(row[category.id]);
      const y = numericValue(row[value.id]);
      if (x !== null && y !== null) scatter.push({ x, y, rowIndex });
    }
    return {
      ...base,
      categoryLabel: category.name,
      valueLabel: value.name,
      points: [],
      scatter,
    };
  }

  const rows: ChartRow[] = sourceRows.map((row) => ({
    category: row[category.id] ?? null,
    value: numericValue(row[value.id]),
  }));
  return {
    ...base,
    categoryLabel: category.name,
    valueLabel: value.name,
    points: rows.map(({ category, value }) => ({
      label: categoryLabel(category),
      value,
    })),
    ...(settings.type === 'pie' ? { pie: buildPieChart(rows) } : {}),
  };
}
