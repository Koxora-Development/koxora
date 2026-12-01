import {
  CHART_PALETTES,
  FONT_FAMILIES,
  MAX_CHART_ROWS,
} from '@koxora/editor-core';
import type { Appearance, Bounds, DataChart } from '@koxora/editor-core';
import { translate } from '@koxora/i18n';

type SvgFactory = (
  tag: string,
  attributes?: Record<string, string | number>,
) => SVGElement;
type ChartText = (
  label: string,
  attributes: Record<string, string | number>,
) => void;

/** Use decimal steps and normalize before subtraction so a finite series never overflows. */
function chartScale(points: DataChart['points']) {
  let minimum = 0;
  let maximum = 0;
  for (const { value } of points) {
    if (value === null || !Number.isFinite(value)) continue;
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  const magnitude = Math.max(-minimum, maximum);
  if (!magnitude) maximum = 1;
  const unit = magnitude
    ? 10 ** Math.floor(Math.log10(magnitude)) || magnitude
    : 1;
  const min = minimum / unit;
  const max = maximum / unit;
  const step = niceStep((max - min) / 4);
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  const limit = Number.MAX_VALUE / unit;
  const low = Math.max(first * step, -limit);
  const high = Math.min(last * step, limit);
  const tickValues = Array.from({ length: last - first + 1 }, (_, index) => {
    const value = (index + first) * step * unit;
    return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, value));
  });
  return {
    ticks: [...new Set(tickValues)],
    ratio: (value: number) =>
      Math.max(0, Math.min(1, (value / unit - low) / (high - low))),
  };
}

const formatters = new Map<
  string,
  {
    axis: Intl.NumberFormat;
    scientific: Intl.NumberFormat;
    exactAxis: Intl.NumberFormat;
    exactScientific: Intl.NumberFormat;
    count: Intl.NumberFormat;
    percent: Intl.NumberFormat;
  }
>();
function numberFormatters(locale: string) {
  const existing = formatters.get(locale);
  if (existing) return existing;
  const format = {
    axis: new Intl.NumberFormat(locale, { maximumSignificantDigits: 4 }),
    scientific: new Intl.NumberFormat(locale, {
      notation: 'scientific',
      maximumSignificantDigits: 4,
    }),
    exactAxis: new Intl.NumberFormat(locale, { maximumSignificantDigits: 17 }),
    exactScientific: new Intl.NumberFormat(locale, {
      notation: 'scientific',
      maximumSignificantDigits: 17,
    }),
    count: new Intl.NumberFormat(locale),
    percent: new Intl.NumberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: 1,
    }),
  };
  formatters.set(locale, format);
  return format;
}

function fittedLabel(label: string, width: number, size: number) {
  const chars = Array.from(label.replace(/\s+/gu, ' ').trim());
  const limit = Math.max(1, Math.floor(width / (size * 0.65)));
  return chars.length <= limit
    ? chars.join('')
    : `${chars
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`;
}

function axisNumber(
  format: ReturnType<typeof numberFormatters>,
  value: number,
  exact = false,
) {
  const magnitude = Math.abs(value);
  const scientific = magnitude >= 1e7 || (magnitude > 0 && magnitude < 1e-4);
  if (exact)
    return (scientific ? format.exactScientific : format.exactAxis).format(
      value,
    );
  return (scientific ? format.scientific : format.axis).format(value);
}

function niceStep(rough: number) {
  const unit = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5].find((factor) => factor * unit >= rough) ?? 10) * unit;
}

function numericScale(minimum: number, maximum: number, inset = 0) {
  if (minimum === maximum) return { ticks: [minimum], ratio: () => 0.5 };
  // Subtract directly to retain small differences between large same-sign values.
  // Halve both ends only if the full span overflows.
  const normalizer = Number.isFinite(maximum - minimum) ? 1 : 2;
  const low = minimum / normalizer;
  const span = maximum / normalizer - low;
  const step = niceStep((span / 4) * normalizer);
  const first = Math.ceil(minimum / step);
  const last = Math.floor(maximum / step);
  const ticks =
    Number.isSafeInteger(first) &&
    Number.isSafeInteger(last) &&
    last > first &&
    last - first <= 5
      ? Array.from({ length: last - first + 1 }, (_, index) =>
          Math.max(minimum, Math.min(maximum, (first + index) * step)),
        )
      : [minimum, minimum / 2 + maximum / 2, maximum];
  return {
    ticks: [...new Set(ticks)],
    ratio: (value: number) =>
      inset + ((value / normalizer - low) / span) * (1 - 2 * inset),
  };
}

function frequencyScale(maximum: number) {
  const step = Math.max(1, Math.ceil(niceStep(maximum / 4)));
  const high = Math.ceil(maximum / step) * step;
  return {
    ticks: Array.from({ length: high / step + 1 }, (_, index) => index * step),
    ratio: (value: number) => value / high,
  };
}

function numericTickLabels(
  ticks: number[],
  format: ReturnType<typeof numberFormatters>,
) {
  const labels = ticks.map((value) => axisNumber(format, value));
  return new Set(labels).size === ticks.length
    ? labels
    : ticks.map((value) => axisNumber(format, value, true));
}

function appendNumericChart(
  content: SVGElement,
  chart: DataChart,
  box: Bounds,
  labelSize: number,
  valueLabel: string,
  noValues: string,
  appearance: Appearance,
  locale: string,
  text: ChartText,
  svg: SvgFactory,
) {
  const scatter = chart.type === 'scatter' ? (chart.scatter ?? []) : [];
  const histogram = chart.type === 'histogram' ? (chart.histogram ?? []) : [];
  const xValues = [
    ...scatter.map(({ x }) => x),
    ...histogram.flatMap(({ lower, upper }) => [lower, upper]),
  ];
  const xScale = numericScale(
    xValues.length ? Math.min(...xValues) : 0,
    xValues.length ? Math.max(...xValues) : 1,
    chart.type === 'scatter' ? 0.06 : 0,
  );
  const yValues = scatter.map(({ y }) => y);
  const yScale =
    chart.type === 'histogram'
      ? frequencyScale(Math.max(1, ...histogram.map(({ count }) => count)))
      : numericScale(
          yValues.length ? Math.min(...yValues) : 0,
          yValues.length ? Math.max(...yValues) : 1,
          0.06,
        );
  const number = numberFormatters(locale);
  const yLabels =
    chart.type === 'histogram'
      ? yScale.ticks.map((value) => number.count.format(value))
      : numericTickLabels(yScale.ticks, number);
  const tickWidth = Math.min(
    box.width * 0.37,
    Math.max(...yLabels.map((label) => label.length)) * labelSize * 0.65,
  );
  const left = box.x + labelSize * 1.8 + tickWidth;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  const plotWidth = right - left;
  const plotHeight = bottom - top;
  if (plotWidth < 12 || plotHeight < 12) return;

  const x = (value: number) => left + xScale.ratio(value) * plotWidth;
  const y = (value: number) => bottom - yScale.ratio(value) * plotHeight;
  const axisLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    opacity: number,
  ) =>
    content.append(
      svg('line', {
        x1,
        y1,
        x2,
        y2,
        stroke: appearance.textColor,
        'stroke-opacity': opacity,
      }),
    );
  let previousY = Infinity;
  for (const [index, value] of yScale.ticks.entries()) {
    const position = y(value);
    axisLine(left, position, right, position, value === 0 ? 0.5 : 0.17);
    if (previousY - position < labelSize * 1.3) continue;
    const label = yLabels[index];
    text(
      label.length * labelSize * 0.65 <= tickWidth
        ? label
        : fittedLabel(label, tickWidth, labelSize),
      {
        x: left - labelSize * 0.5,
        y: position,
        'text-anchor': 'end',
        'font-size': labelSize,
        'data-chart-tick': '',
      },
    );
    previousY = position;
  }
  const xLabels = numericTickLabels(xScale.ticks, number);
  let previousRight = -Infinity;
  for (const [index, value] of xScale.ticks.entries()) {
    const position = x(value);
    if (chart.type === 'scatter')
      axisLine(position, top, position, bottom, value === 0 ? 0.5 : 0.17);
    axisLine(position, bottom, position, bottom + labelSize * 0.28, 0.5);
    const label = fittedLabel(xLabels[index], plotWidth, labelSize);
    const labelWidth = Math.min(plotWidth, label.length * labelSize * 0.65);
    const start = Math.min(
      right - labelWidth,
      Math.max(left, position - labelWidth / 2),
    );
    if (start < previousRight + labelSize * 0.5) continue;
    text(label, {
      x: start,
      y: bottom + labelSize * 0.9,
      'text-anchor': 'start',
      'font-size': labelSize,
      'data-chart-x-tick': '',
    });
    previousRight = start + labelWidth;
  }
  axisLine(left, top, left, bottom, 0.5);
  axisLine(left, bottom, right, bottom, 0.5);
  const middleY = (top + bottom) / 2;
  const axisX = box.x + labelSize / 2;
  text(fittedLabel(valueLabel, plotHeight, labelSize), {
    x: axisX,
    y: middleY,
    transform: `rotate(-90 ${axisX} ${middleY})`,
    'font-size': labelSize,
    'font-weight': 600,
    'data-chart-axis': 'value',
  });
  text(fittedLabel(chart.categoryLabel, plotWidth, labelSize), {
    x: (left + right) / 2,
    y: bottom + labelSize * 2.5,
    'font-size': labelSize,
    'font-weight': 600,
    'data-chart-axis': 'category',
  });
  if (noValues) {
    text(fittedLabel(noValues, plotWidth, labelSize), {
      x: (left + right) / 2,
      y: middleY,
      'font-size': labelSize,
      'data-chart-no-values': '',
    });
    return;
  }
  const color = CHART_PALETTES[chart.palette][0];
  const markTitle = (mark: SVGElement, label: string) => {
    const title = svg('title');
    title.textContent = label;
    mark.append(title);
    content.append(mark);
  };
  const xLabel = fittedLabel(chart.categoryLabel, 640, 12);
  const yLabel = fittedLabel(valueLabel, 640, 12);
  for (const point of scatter)
    markTitle(
      svg('circle', {
        cx: x(point.x),
        cy: y(point.y),
        r: Math.max(
          1.6,
          Math.min(labelSize * 0.32, plotWidth * 0.025, plotHeight * 0.035),
        ),
        fill: color,
        'fill-opacity': 0.85,
        'pointer-events': 'visiblePainted',
        'data-chart-scatter-point': point.rowIndex,
      }),
      translate(locale, 'data.chartScatterPoint', {
        xLabel,
        x: axisNumber(number, point.x, true),
        yLabel,
        y: axisNumber(number, point.y, true),
      }),
    );
  for (const [index, { lower, upper, count }] of histogram.entries()) {
    const single = lower === upper;
    const start = single ? left + plotWidth * 0.2 : x(lower);
    const end = single ? right - plotWidth * 0.2 : x(upper);
    const peak = y(count);
    const lowerLabel = axisNumber(number, lower, true);
    const upperLabel = axisNumber(number, upper, true);
    const range = single
      ? lowerLabel
      : `[${lowerLabel}; ${upperLabel}${index === histogram.length - 1 ? ']' : ')'}`;
    markTitle(
      svg('rect', {
        x: start,
        y: peak,
        width: Math.max(0, end - start),
        height: Math.max(0, bottom - peak),
        fill: color,
        'fill-opacity': 0.82,
        stroke: appearance.textColor,
        'stroke-opacity': 0.5,
        'stroke-width': 0.75,
        'pointer-events': 'visiblePainted',
        'data-chart-histogram-bin': index,
        'data-chart-count': count,
      }),
      translate(locale, 'data.chartHistogramBin', {
        range,
        count: number.count.format(count),
      }),
    );
    const label = number.count.format(count);
    if (
      count > 0 &&
      peak - top > labelSize &&
      end - start > label.length * labelSize * 0.85
    )
      text(label, {
        x: (start + end) / 2,
        y: peak - labelSize * 0.65,
        'font-size': labelSize,
        'data-chart-bin-count': index,
      });
  }
}

function appendPieChart(
  content: SVGElement,
  chart: DataChart,
  box: Bounds,
  labelSize: number,
  locale: string,
  text: ChartText,
  svg: SvgFactory,
) {
  if (chart.pie?.status !== 'ready') return;
  const { slices } = chart.pie;
  const colors = CHART_PALETTES[chart.palette];
  const rowHeight = labelSize * 1.45;
  const legendHeight = rowHeight * (slices.length + 1);
  const inset = labelSize * 0.75;
  const inline = box.width >= Math.max(labelSize * 24, box.height * 1.05);
  const legendVisible =
    box.height >= legendHeight + (inline ? 0 : labelSize * 5);
  const diskWidth = legendVisible && inline ? box.width * 0.44 : box.width;
  const diskHeight =
    legendVisible && !inline ? box.height - legendHeight : box.height;
  const radius = Math.max(0, Math.min(diskWidth, diskHeight) / 2 - inset);
  const cx = box.x + diskWidth / 2;
  const cy = box.y + diskHeight / 2;
  const edge = (turns: number) => {
    const angle = (turns - 0.25) * 2 * Math.PI;
    return `${cx + radius * Math.cos(angle)} ${cy + radius * Math.sin(angle)}`;
  };
  const arc = (turns: number) => `A ${radius} ${radius} 0 0 1 ${edge(turns)}`;
  let start = 0;
  for (const [index, { share }] of slices.entries()) {
    const end = Math.min(1, start + share);
    if (end <= start || radius <= 0) continue;
    const attrs = {
      fill: colors[index % colors.length],
      'data-chart-slice': index,
    };
    content.append(
      end - start >= 1
        ? svg('circle', { ...attrs, cx, cy, r: radius })
        : svg('path', {
            ...attrs,
            d: `M ${cx} ${cy} L ${edge(start)} ${end - start > 0.5 ? `${arc((start + end) / 2)} ` : ''}${arc(end)} Z`,
          }),
    );
    start = end;
  }
  if (!legendVisible) return;

  const legendLeft = inline ? box.x + diskWidth + inset : box.x + inset;
  const legendRight = box.x + box.width - inset;
  const legendTop = inline
    ? box.y + (box.height - legendHeight) / 2
    : box.y + diskHeight;
  const legendWidth = legendRight - legendLeft;
  const percent = numberFormatters(locale).percent;
  const shares = slices.map(({ share }) => {
    if (share < 0.001)
      return translate(locale, 'data.chartPieSmallShare', {
        value: percent.format(0.001),
      });
    if (slices.length > 1 && share > 0.999)
      return translate(locale, 'data.chartPieLargeShare', {
        value: percent.format(0.999),
      });
    return percent.format(share);
  });
  const shareWidth =
    Math.max(...shares.map((share) => share.length)) * labelSize * 0.65;
  const categoryX = legendLeft + labelSize * 1.35;
  text(
    fittedLabel(
      `${chart.categoryLabel} · ${chart.valueLabel}`,
      legendWidth,
      labelSize,
    ),
    {
      x: legendLeft,
      y: legendTop + rowHeight / 2,
      'text-anchor': 'start',
      'font-size': labelSize,
      'font-weight': 600,
      'data-chart-pie-fields': '',
    },
  );
  for (const [index, { label, grouped }] of slices.entries()) {
    const y = legendTop + rowHeight * (index + 1.5);
    content.append(
      svg('rect', {
        x: legendLeft,
        y: y - labelSize * 0.4,
        width: labelSize * 0.8,
        height: labelSize * 0.8,
        rx: 1,
        fill: colors[index % colors.length],
        'data-chart-pie-swatch': index,
      }),
    );
    const name = grouped
      ? translate(locale, 'data.chartPieOther')
      : label.trim() || translate(locale, 'data.chartPieBlank');
    text(
      fittedLabel(
        name,
        legendRight - shareWidth - categoryX - inset,
        labelSize,
      ),
      {
        x: categoryX,
        y,
        'text-anchor': 'start',
        'font-size': labelSize,
        'data-chart-pie-label': index,
        ...(grouped ? { 'data-chart-pie-grouped': '' } : {}),
      },
    );
    text(shares[index], {
      x: legendRight,
      y,
      'text-anchor': 'end',
      'font-size': labelSize,
      'data-chart-pie-share': index,
    });
  }
}

export function appendDataChart(
  group: SVGElement,
  chart: DataChart,
  width: number,
  height: number,
  appearance: Appearance,
  locale: string,
  svg: SvgFactory,
) {
  const { type, palette, title, categoryLabel, valueLabel, points, rowCount } =
    chart;
  const number = numberFormatters(locale);
  const numeric = type === 'scatter' || type === 'histogram';
  const axisValueLabel =
    type === 'histogram' ? translate(locale, 'chart.frequency') : valueLabel;
  const pairs = chart.scatter?.length ?? 0;
  const counted =
    chart.histogram?.reduce((total, bin) => total + bin.count, 0) ?? 0;
  const pieStatus = type === 'pie' ? (chart.pie?.status ?? 'empty') : null;
  let noValues = '';
  if (type === 'scatter') {
    if (!pairs) noValues = translate(locale, 'data.chartScatterEmpty');
  } else if (pieStatus === 'negative') {
    noValues = translate(locale, 'data.chartPieNegative');
  } else if (pieStatus === 'empty') {
    noValues = translate(locale, 'data.chartPieEmpty');
  } else if (
    !pieStatus &&
    (type === 'histogram'
      ? !counted
      : !points.some(({ value }) => value !== null))
  ) {
    noValues = translate(locale, 'data.chartNoValues');
  }
  const shown = numeric ? Math.min(rowCount, MAX_CHART_ROWS) : points.length;
  const preview =
    rowCount > shown
      ? translate(locale, 'data.chartPreviewRows', {
          shown: number.count.format(shown),
          total: number.count.format(rowCount),
        })
      : '';
  const summary =
    type === 'scatter' && pairs
      ? translate(locale, 'data.chartScatterSummary', {
          count: number.count.format(pairs),
        })
      : type === 'histogram' && counted
        ? translate(locale, 'data.chartHistogramSummary', {
            count: number.count.format(counted),
          })
        : '';
  const description = svg('desc');
  description.textContent = [
    categoryLabel,
    axisValueLabel,
    summary,
    noValues,
    preview,
  ]
    .filter(Boolean)
    .join('. ');
  const content = svg('svg', {
    width,
    height,
    overflow: 'hidden',
    opacity: appearance.opacity,
    'data-chart': type,
    'data-chart-palette': palette,
    'pointer-events': 'none',
    'font-family': FONT_FAMILIES[appearance.fontFamily],
    ...(numeric
      ? { role: 'img', 'aria-label': `${title}. ${description.textContent}` }
      : {}),
  });
  group.append(description, content);
  if (width <= 0 || height <= 0) return;

  const padding = Math.min(16, width * 0.055, height * 0.065);
  const titleSize = Math.min(
    30,
    appearance.fontSize,
    height * 0.175,
    width * 0.135,
  );
  const text = (label: string, attributes: Record<string, string | number>) => {
    const element = svg('text', {
      class: 'scene-label',
      fill: appearance.textColor,
      'dominant-baseline': 'central',
      'text-anchor': 'middle',
      ...attributes,
    });
    element.textContent = label;
    content.append(element);
  };
  const titleX =
    appearance.align === 'left'
      ? padding
      : appearance.align === 'right'
        ? width - padding
        : width / 2;
  text(fittedLabel(title, width - 2 * padding, titleSize), {
    x: titleX,
    y: padding + titleSize / 2,
    'data-chart-title': '',
    'font-size': titleSize,
    'font-weight': appearance.fontWeight,
    'font-style': appearance.fontStyle,
    'text-decoration': appearance.textDecoration,
    'text-anchor':
      appearance.align === 'left'
        ? 'start'
        : appearance.align === 'right'
          ? 'end'
          : 'middle',
  });

  const labelSize = Math.min(12, width / 30, height / 20);
  const right = width - padding;
  const top = padding + titleSize + labelSize * 1.25;
  const previewText = (left: number) => {
    if (preview) {
      text(fittedLabel(preview, right - left, labelSize), {
        x: right,
        y: height - padding - labelSize / 2,
        'text-anchor': 'end',
        'font-size': labelSize,
        'data-chart-preview': '',
      });
    }
  };
  if (pieStatus) {
    const bottom = height - padding - (preview ? labelSize * 1.65 : 0);
    if (labelSize < 5 || bottom - top < 12) return;
    previewText(padding);
    if (noValues) {
      text(fittedLabel(noValues, right - padding, labelSize), {
        x: width / 2,
        y: (top + bottom) / 2,
        'font-size': labelSize,
        'data-chart-pie-status': pieStatus,
      });
    } else {
      appendPieChart(
        content,
        chart,
        {
          x: padding,
          y: top,
          width: right - padding,
          height: bottom - top,
        },
        labelSize,
        locale,
        text,
        svg,
      );
    }
    return;
  }

  const bottom = height - padding - labelSize * (preview ? 4.8 : 3.4);
  if (numeric) {
    if (labelSize < 5 || bottom - top < 12) return;
    appendNumericChart(
      content,
      chart,
      { x: padding, y: top, width: right - padding, height: bottom - top },
      labelSize,
      axisValueLabel,
      noValues,
      appearance,
      locale,
      text,
      svg,
    );
    previewText(padding);
    return;
  }

  const scale = chartScale(points);
  const tickLabels = scale.ticks.map((value) => axisNumber(number, value));
  const tickWidth =
    Math.max(...tickLabels.map((label) => label.length)) * labelSize * 0.64;
  const left = padding + labelSize * 1.8 + tickWidth;
  if (labelSize < 5 || right - left < 12 || bottom - top < 12) return;

  const y = (value: number) => bottom - scale.ratio(value) * (bottom - top);
  const plotHeight = bottom - top;
  const plotWidth = right - left;
  const tick = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    opacity: number,
  ) =>
    svg('line', {
      x1,
      y1,
      x2,
      y2,
      stroke: appearance.textColor,
      'stroke-opacity': opacity,
    });
  const zero = y(0);
  for (const [index, value] of scale.ticks.entries()) {
    const position = y(value);
    content.append(
      tick(left, position, right, position, value === 0 ? 0.55 : 0.17),
    );
    if (plotHeight / (scale.ticks.length - 1) > labelSize || value === 0) {
      text(tickLabels[index], {
        x: left - labelSize * 0.5,
        y: position,
        'text-anchor': 'end',
        'font-size': labelSize,
        'data-chart-tick': '',
      });
    }
  }
  content.append(tick(left, top, left, bottom, 0.5));
  const middleY = (top + bottom) / 2;
  const axisX = padding + labelSize / 2;
  text(fittedLabel(valueLabel, plotHeight, labelSize), {
    x: axisX,
    y: middleY,
    transform: `rotate(-90 ${axisX} ${middleY})`,
    'font-weight': 600,
    'font-size': labelSize,
    'data-chart-axis': 'value',
  });
  text(fittedLabel(categoryLabel, plotWidth, labelSize), {
    x: (left + right) / 2,
    y: bottom + labelSize * 2.5,
    'font-weight': 600,
    'font-size': labelSize,
    'data-chart-axis': 'category',
  });
  previewText(left);
  if (noValues) {
    text(fittedLabel(noValues, plotWidth, labelSize), {
      x: (left + right) / 2,
      y: middleY,
      'font-size': labelSize,
      'data-chart-no-values': '',
    });
    return;
  }

  const slot = plotWidth / points.length;
  const x = (index: number) => left + (index + 0.5) * slot;
  const colors = CHART_PALETTES[palette];
  const barWidth = Math.min(slot * 0.72, 46);
  const linePath: string[] = [];
  const areaPath: string[] = [];
  const dots: SVGElement[] = [];
  let connects = false;
  let runEnd: number | null = null;
  const closeAreaRun = () => {
    if (runEnd === null) return;
    areaPath.push(`L ${runEnd} ${zero} Z`);
    runEnd = null;
  };
  for (const [index, { value }] of points.entries()) {
    if (value === null) {
      closeAreaRun();
      connects = false;
      continue;
    }
    const px = x(index);
    const py = y(value);
    if (type === 'column') {
      content.append(
        svg('rect', {
          x: px - barWidth / 2,
          y: value === 0 ? Math.max(top, zero - 1) : Math.min(py, zero),
          width: barWidth,
          height: value === 0 ? 1 : Math.abs(zero - py),
          fill: colors[index % colors.length],
          'data-chart-column': index,
        }),
      );
      continue;
    }
    if (type === 'area') {
      if (!connects) areaPath.push(`M ${px} ${zero}`);
      areaPath.push(`L ${px} ${py}`);
      runEnd = px;
    }
    linePath.push(`${connects ? 'L' : 'M'} ${px} ${py}`);
    connects = true;
    dots.push(
      svg('circle', {
        cx: px,
        cy: py,
        r: Math.min(2.8, Math.max(1, slot * 0.24)),
        fill: colors[0],
        'data-chart-point': index,
      }),
    );
  }
  closeAreaRun();
  if (areaPath.length) {
    content.append(
      svg('path', {
        d: areaPath.join(' '),
        fill: colors[0],
        'fill-opacity': 0.25,
        'data-chart-area': '',
      }),
    );
  }
  if (linePath.length) {
    content.append(
      svg('path', {
        d: linePath.join(' '),
        fill: 'none',
        stroke: colors[0],
        'stroke-width': 2.4,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'data-chart-line': '',
      }),
      ...dots,
    );
  }

  const count = Math.min(
    points.length,
    12,
    Math.max(1, Math.floor(plotWidth / (labelSize * 4.8))),
  );
  const labelWidth = (plotWidth / count) * 0.9;
  for (let pick = 0; pick < count; pick++) {
    const index =
      count === 1
        ? Math.floor(points.length / 2)
        : Math.round((pick * (points.length - 1)) / (count - 1));
    const position = x(index);
    const anchor =
      position - labelWidth / 2 < left
        ? 'start'
        : position + labelWidth / 2 > right
          ? 'end'
          : 'middle';
    content.append(
      tick(position, bottom, position, bottom + labelSize * 0.27, 0.5),
    );
    text(
      fittedLabel(
        points[index].label,
        anchor === 'middle' ? labelWidth : labelWidth / 2,
        labelSize,
      ),
      {
        x: position,
        y: bottom + labelSize * 0.9,
        'font-size': labelSize,
        'text-anchor': anchor,
        'data-chart-category': index,
      },
    );
  }
}
