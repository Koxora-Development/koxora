import { DEFAULT_APPEARANCE, type DataChart } from '@koxora/editor-core';
import { describe, expect, it } from 'vitest';
import { appendDataChart } from './data-chart-svg';

class SvgPart {
  children: SvgPart[] = [];
  textContent = '';
  constructor(
    readonly tag: string,
    readonly attrs: Record<string, string | number> = {},
  ) {}
  append(...children: SvgPart[]) {
    this.children.push(...children);
  }
}

function chartSvg(
  values: DataChart['points'][number]['value'][],
  options: Partial<DataChart> = {},
  locale = 'en',
  size = { width: 480, height: 300 },
) {
  const group = new SvgPart('g');
  appendDataChart(
    group as unknown as SVGElement,
    {
      type: 'column',
      palette: 'warm',
      title: 'Monthly revenue',
      categoryLabel: 'Month',
      valueLabel: 'Revenue',
      points: values.map((value, i) => ({ value, label: `Month ${i + 1}` })),
      rowCount: values.length,
      ...options,
    },
    size.width,
    size.height,
    DEFAULT_APPEARANCE,
    locale,
    (tag, attrs) => new SvgPart(tag, attrs) as unknown as SVGElement,
  );
  return {
    description: group.children[0],
    content: group.children[1].children,
  };
}

describe('native data chart SVG', () => {
  it('uses one zero baseline for signed columns and omits missing values', () => {
    const { content } = chartSvg([25, -15, null, 0]);
    const columns = content.filter(({ attrs }) => 'data-chart-column' in attrs);
    expect(columns.map(({ attrs }) => attrs['data-chart-column'])).toEqual([
      0, 1, 3,
    ]);
    expect(+columns[0].attrs.y + +columns[0].attrs.height).toBeCloseTo(
      +columns[1].attrs.y,
    );
    expect(columns[0].attrs.fill).not.toEqual(columns[1].attrs.fill);
    expect(columns[2].attrs.height).toBe(1);
  });

  it('starts a new line after a missing value and shows isolated points', () => {
    const { content } = chartSvg([null, 1, 2, null, 4, null], { type: 'line' });
    const line = content.find(({ attrs }) => 'data-chart-line' in attrs)!;
    expect(String(line.attrs.d).match(/[ML]/g)).toEqual(['M', 'L', 'M']);
    expect(
      content.filter(({ attrs }) => 'data-chart-point' in attrs),
    ).toHaveLength(3);
  });

  it('spreads scatter points by numeric distances and labels their original rows', () => {
    const { description, content } = chartSvg([], {
      type: 'scatter',
      categoryLabel: 'Hours',
      valueLabel: 'Revenue',
      rowCount: 145,
      scatter: [
        { x: -2, y: -5, rowIndex: 0 },
        { x: 2, y: 10, rowIndex: 3 },
        { x: 14, y: 2, rowIndex: 6 },
      ],
    });
    const marks = content.filter(
      ({ attrs }) => 'data-chart-scatter-point' in attrs,
    );
    expect(marks.map(({ attrs }) => attrs['data-chart-scatter-point'])).toEqual(
      [0, 3, 6],
    );
    const [first, second, third] = marks.map(({ attrs }) => Number(attrs.cx));
    expect(third - second).toBeCloseTo(3 * (second - first));
    expect(Number(marks[0].attrs.cy)).toBeGreaterThan(
      Number(marks[2].attrs.cy),
    );
    expect(Number(marks[2].attrs.cy)).toBeGreaterThan(
      Number(marks[1].attrs.cy),
    );
    expect(marks[0].children[0].textContent).toBe('Hours -2 · Revenue -5');
    expect(marks[0].attrs['pointer-events']).toBe('visiblePainted');
    expect(description.textContent).toContain('Plotted pairs 3');
    expect(description.textContent).toContain('Showing 100 of 145 rows');
    expect(content.every(({ attrs }) => !('data-chart-line' in attrs))).toBe(
      true,
    );
  });

  it('draws adjacent histogram intervals proportionally and localizes integer frequency', () => {
    const { description, content } = chartSvg(
      [],
      {
        type: 'histogram',
        categoryLabel: 'Menge',
        valueLabel: '',
        histogram: [
          { lower: -12, upper: -8, count: 1 },
          { lower: -8, upper: 0, count: 3 },
          { lower: 0, upper: 4, count: 0 },
        ],
      },
      'de',
    );
    const bins = content.filter(
      ({ attrs }) => 'data-chart-histogram-bin' in attrs,
    );
    expect(bins.map(({ attrs }) => attrs['data-chart-count'])).toEqual([
      1, 3, 0,
    ]);
    expect(Number(bins[1].attrs.x)).toBeCloseTo(
      Number(bins[0].attrs.x) + Number(bins[0].attrs.width),
    );
    expect(Number(bins[2].attrs.x)).toBeCloseTo(
      Number(bins[1].attrs.x) + Number(bins[1].attrs.width),
    );
    expect(Number(bins[1].attrs.width)).toBeCloseTo(
      2 * Number(bins[0].attrs.width),
    );
    expect(Number(bins[1].attrs.height)).toBeCloseTo(
      3 * Number(bins[0].attrs.height),
    );
    expect(bins[2].attrs.height).toBe(0);
    expect(bins[0].children[0].textContent).toBe('[-12; -8) · Anzahl 1');
    expect(bins[2].children[0].textContent).toBe('[0; 4] · Anzahl 0');
    expect(
      content.find(({ attrs }) => attrs['data-chart-axis'] === 'value')
        ?.textContent,
    ).toBe('Anzahl');
    expect(
      content
        .filter(({ attrs }) => 'data-chart-tick' in attrs)
        .map(({ textContent }) => textContent),
    ).toEqual(['0', '1', '2', '3']);
    expect(description.textContent).toContain('Gezählte Werte 4');
  });

  it('keeps constant, close, and extreme numeric axes finite', () => {
    const { content: scatter } = chartSvg([], {
      type: 'scatter',
      scatter: [
        { x: Number.MAX_SAFE_INTEGER - 1, y: -Number.MAX_VALUE, rowIndex: 0 },
        { x: Number.MAX_SAFE_INTEGER, y: Number.MAX_VALUE, rowIndex: 1 },
      ],
    });
    const marks = scatter.filter(
      ({ attrs }) => 'data-chart-scatter-point' in attrs,
    );
    expect(Number(marks[0].attrs.cx)).toBeLessThan(Number(marks[1].attrs.cx));
    expect(Number(marks[0].attrs.cy)).toBeGreaterThan(
      Number(marks[1].attrs.cy),
    );
    const { content: histogram } = chartSvg([], {
      type: 'histogram',
      valueLabel: '',
      histogram: [
        { lower: -Number.MIN_VALUE, upper: -Number.MIN_VALUE, count: 4 },
      ],
    });
    const bin = histogram.find(
      ({ attrs }) => 'data-chart-histogram-bin' in attrs,
    )!;
    expect(Number(bin.attrs.width)).toBeGreaterThan(0);
    expect(Number(bin.attrs.height)).toBeGreaterThan(0);
    for (const { attrs } of [...scatter, ...histogram])
      for (const value of Object.values(attrs))
        if (typeof value === 'number')
          expect(Number.isFinite(value)).toBe(true);
  });

  it('localizes an empty scatter and fits numeric labels on narrow plots', () => {
    const { content, description } = chartSvg(
      [],
      { type: 'scatter', scatter: [] },
      'de',
    );
    expect(description.textContent).toContain('Keine vollständigen X/Y-Paare');
    expect(content.some(({ attrs }) => 'data-chart-no-values' in attrs)).toBe(
      true,
    );
    expect(
      content.some(({ attrs }) => 'data-chart-scatter-point' in attrs),
    ).toBe(false);
    const narrow = chartSvg(
      [],
      {
        type: 'scatter',
        scatter: [
          { x: -Number.MAX_VALUE, y: 5, rowIndex: 0 },
          { x: Number.MAX_VALUE, y: 5, rowIndex: 7 },
        ],
      },
      'en',
      { width: 155, height: 125 },
    );
    const ticks = narrow.content.filter(
      ({ attrs }) => 'data-chart-x-tick' in attrs,
    );
    expect(ticks.length).toBeGreaterThan(0);
    expect(new Set(ticks.map(({ textContent }) => textContent)).size).toBe(
      ticks.length,
    );
    expect(
      ticks.every(({ attrs }) => Number(attrs.x) >= 0 && Number(attrs.x) < 155),
    ).toBe(true);
  });

  it('closes each signed area run against the same baseline', () => {
    const { content } = chartSvg([4, -2, null, -3, -1], { type: 'area' });
    const area = content.find(({ attrs }) => 'data-chart-area' in attrs)!;
    const runs = String(area.attrs.d).match(/M [^M]+? Z/g)!;
    const heights = runs.map((run) =>
      [...run.matchAll(/[ML] \S+ (\S+)/g)].map(([, y]) => Number(y)),
    );
    expect(heights).toHaveLength(2);
    const baseline = heights[0][0];
    expect(heights[0][1]).toBeLessThan(baseline);
    expect(heights[0][2]).toBeGreaterThan(baseline);
    expect(heights[1][1]).toBeGreaterThan(baseline);
    for (const run of heights) {
      expect(run[0]).toBe(baseline);
      expect(run.at(-1)).toBe(baseline);
    }
  });

  it('draws a full pie for one positive category and localizes its blank label', () => {
    const { content } = chartSvg(
      [null, 0, Number.MAX_VALUE],
      {
        type: 'pie',
        pie: { status: 'ready', slices: [{ label: '', share: 1 }] },
      },
      'de',
    );
    expect(content.find(({ attrs }) => 'data-chart-slice' in attrs)?.tag).toBe(
      'circle',
    );
    expect(
      content.find(({ attrs }) => 'data-chart-pie-label' in attrs)?.textContent,
    ).toBe('Leere Kategorie');
    const percent = content.find(
      ({ attrs }) => 'data-chart-pie-share' in attrs,
    )?.textContent;
    expect(percent?.replace(/\s+/gu, '')).toBe('100%');
    expect(content.some(({ attrs }) => 'data-chart-axis' in attrs)).toBe(false);
  });

  it('matches each pie segment to its legend color and labels grouped slices and truncation', () => {
    const { content } = chartSvg([1, 2, 3], {
      type: 'pie',
      rowCount: 120,
      pie: {
        status: 'ready',
        slices: [
          { label: 'Big category', share: 0.99999 },
          { label: '', share: 0.00001, grouped: true },
        ],
      },
    });
    const segments = content.filter(({ attrs }) => 'data-chart-slice' in attrs);
    expect(segments).toHaveLength(2);
    expect(String(segments[0].attrs.d).match(/A/g)).toHaveLength(2);
    expect(
      segments.every(({ attrs }) => !/NaN|Infinity/.test(String(attrs.d))),
    ).toBe(true);
    expect(segments.map(({ attrs }) => attrs.fill)).toEqual(
      content
        .filter(({ attrs }) => 'data-chart-pie-swatch' in attrs)
        .map(({ attrs }) => attrs.fill),
    );
    expect(
      content.find(({ attrs }) => 'data-chart-pie-grouped' in attrs)
        ?.textContent,
    ).toBe('Other categories');
    expect(
      content
        .filter(({ attrs }) => 'data-chart-pie-share' in attrs)
        .map(({ textContent }) => textContent),
    ).toEqual(['> 99.9%', '< 0.1%']);
    expect(
      content.find(({ attrs }) => 'data-chart-preview' in attrs)?.textContent,
    ).toBe('Showing 3 of 120 rows');
  });

  it.each([
    ['negative', [-1, 10], 'Pie charts require nonnegative values'],
    ['empty', [0, null], 'No positive values'],
  ] as const)(
    'shows a notice for %s pies and omits wedges',
    (status, values, notice) => {
      const { description, content } = chartSvg([...values], {
        type: 'pie',
        pie: { status },
      });
      expect(content.some(({ attrs }) => 'data-chart-slice' in attrs)).toBe(
        false,
      );
      expect(
        content.find(({ attrs }) => attrs['data-chart-pie-status'] === status)
          ?.textContent,
      ).toBe(notice);
      expect(description.textContent).toContain(notice);
    },
  );

  it('draws finite coordinates for signed extremes, subnormals and zeroes', () => {
    for (const values of [
      [-Number.MAX_VALUE, Number.MAX_VALUE],
      [-Number.MIN_VALUE, Number.MIN_VALUE],
      [0, 0],
    ]) {
      const { content } = chartSvg(values, { type: 'line' });
      const line = content.find(({ attrs }) => 'data-chart-line' in attrs)!;
      expect(line.attrs.d).not.toMatch(/NaN|Infinity/);
      for (const { attrs } of content)
        for (const value of Object.values(attrs))
          if (typeof value === 'number')
            expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('localizes the missing-value and preview notices with bounded labels', () => {
    const { description, content } = chartSvg(
      [null, null],
      { rowCount: 10000 },
      'de',
    );
    expect(description.textContent).toContain('Keine Zahlenwerte');
    expect(description.textContent).toContain('Zeigt 2 von 10.000 Zeilen');
    expect(
      content.filter(({ attrs }) => 'data-chart-axis' in attrs),
    ).toHaveLength(2);
    expect(
      chartSvg([3], {}, 'en', { width: 10, height: 10 }).content,
    ).toHaveLength(1);
  });
});
