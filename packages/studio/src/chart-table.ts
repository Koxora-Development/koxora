import { pieShares } from './data-chart-svg';
import type { DataChart } from '@koxora/editor-core';
import { translate } from '@koxora/i18n';

// Use only the plotted projection. In particular pie categories stay grouped,
// histogram bins stay aggregated and omitted source rows are never exported.
function chartRows(chart: DataChart, locale: string): string[][] {
  const { categoryLabel, valueLabel, radar, pie, histogram, bubble, scatter } =
    chart;
  const number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 17 })
    .format;
  if (radar)
    return [
      [translate(locale, 'chart.type.radar'), ...radar.axes],
      ...radar.series.map(({ rowIndex, values }) => [
        translate(locale, 'data.chartRadarSeries', {
          row: number(rowIndex + 1),
        }),
        ...values.map(number),
      ]),
    ];
  if (pie) {
    if (pie.status !== 'ready') return [];
    const shares = pieShares(pie.slices, locale);
    return [
      [categoryLabel, valueLabel + ' (%)'],
      ...pie.slices.map((slice, index) => [
        slice.grouped
          ? translate(locale, 'data.chartPieOther')
          : slice.label.trim() || translate(locale, 'data.chartPieBlank'),
        shares[index],
      ]),
    ];
  }
  if (chart.box) {
    const box = chart.box;
    return [
      [translate(locale, 'chart.type.box'), categoryLabel],
      ...(['min', 'q1', 'median', 'q3', 'max', 'count'] as const).map((key) => [
        translate(locale, `chart.box.${key}`),
        number(box[key]),
      ]),
    ];
  }
  if (histogram)
    return [
      [categoryLabel, translate(locale, 'chart.frequency')],
      ...histogram.map(({ lower, upper, count }, i) => [
        '[' +
          number(lower) +
          ' … ' +
          number(upper) +
          (i === histogram.length - 1 ? ']' : ')'),
        number(count),
      ]),
    ];
  if (bubble)
    return [
      [categoryLabel, valueLabel, bubble.sizeLabel],
      ...bubble.points.map(({ x, y, size }) => [
        number(x),
        number(y),
        number(size),
      ]),
    ];
  if (scatter)
    return [
      [categoryLabel, valueLabel],
      ...scatter.map(({ x, y }) => [number(x), number(y)]),
    ];
  return [
    [categoryLabel, valueLabel],
    ...chart.points.map(({ label, value }) => [
      label,
      value === null ? '—' : number(value),
    ]),
  ];
}

export function chartTable(output: Document, chart: DataChart, locale: string) {
  const [headers, ...rows] = chartRows(chart, locale);
  if (!rows.length) return null;
  const details = output.createElement('details');
  details.className = 'chart-values';
  const summary = output.createElement('summary');
  summary.textContent = [translate(locale, 'chart.values'), chart.title]
    .filter(Boolean)
    .join(' · ');
  const viewport = output.createElement('div');
  viewport.tabIndex = 0;
  const table = output.createElement('table');
  table.setAttribute('aria-label', summary.textContent);
  const heading = table.createTHead().insertRow();
  for (const name of headers) {
    const header = output.createElement('th');
    header.scope = 'col';
    header.textContent = name;
    heading.append(header);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const text of values) row.insertCell().textContent = text;
  }
  viewport.append(table);
  details.append(summary, viewport);
  return details;
}
