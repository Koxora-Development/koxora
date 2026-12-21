import { useLayoutEffect, useRef } from 'react';
import {
  buildChartForDataset,
  contrastingColor,
  DEFAULT_APPEARANCE,
  type ChartSettings,
} from '@koxora/editor-core';
import { translate } from '@koxora/i18n';
import type { Dataset } from '@koxora/project';
import { chartTable } from './chart-table';
import { appendDataChart } from './data-chart-svg';

const width = 480;
const height = 320;
const background = '#ffffff';
const appearance = {
  ...DEFAULT_APPEARANCE,
  fill: background,
  textColor: contrastingColor(background),
};

function svg(tag: string, attributes: Record<string, string | number> = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, String(value));
  return element;
}

export function ChartInsertPreview({
  locale,
  dataset,
  settings,
}: {
  locale: string;
  dataset: Dataset;
  settings: ChartSettings;
}) {
  const values = useRef<HTMLDivElement>(null);
  const group = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    const element = group.current!;
    element.replaceChildren();
    const chart = buildChartForDataset(settings, dataset);
    const target = values.current!;
    const expanded = target.querySelector('details')?.open;
    const table = chart && chartTable(document, chart, locale);
    if (table) table.open = !!expanded;
    target.replaceChildren(...(table ? [table] : []));
    if (chart)
      appendDataChart(element, chart, width, height, appearance, locale, svg);
  }, [dataset, settings, locale]);
  const label = translate(locale, 'chart.preview');
  return (
    <figure className="chart-insert-preview">
      <figcaption>{label}</figcaption>
      <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`}>
        <rect width={width} height={height} fill={background} />
        <g ref={group} />
      </svg>
      <div ref={values} />
    </figure>
  );
}
