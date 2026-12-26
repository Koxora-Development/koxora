import { describe, expect, it } from 'vitest';
import {
  chartProfileVersion,
  createProject,
  DATA_CHART_FEATURE,
  DATA_CHART_KEY,
  exportProject,
  importProject,
  synchronizeIndexes,
  type ChartType,
  type Dataset,
  type Field,
  type Json,
  type Node,
} from '@koxora/project';
import {
  buildDataChart,
  chartFields,
  MAX_CHART_ROWS,
  MAX_RADAR_SERIES,
  readChartSettings,
  suggestChartType,
} from './data-charts';
import { applyEdit } from './editing';
import { buildScene, pickNode } from './scene';
import { StudioHistory } from './studio-history';

function field(name: string, type: Field['type']): Field {
  return {
    id: crypto.randomUUID(),
    name,
    type,
    nullable: true,
    extensions: {},
  };
}

function fixture(
  categoryType: Field['type'] = 'string',
  type: ChartType = 'line',
) {
  const category = field('Month', categoryType);
  const value = field('Orders', 'number');
  const dataset: Dataset = {
    id: crypto.randomUUID(),
    schemaVersion: '1.0.0',
    title: 'Monthly orders',
    fields: [category, value],
    rows: [],
    source: { type: 'csv' },
    extensions: {},
  };
  const node: Node = {
    id: crypto.randomUUID(),
    kind: 'data-chart',
    layerId: crypto.randomUUID(),
    geometry: { x: 0, y: 0, width: 600, height: 420, rotation: 0 },
    content: { text: 'Orders by month' },
    metadata: {},
    assetIds: [],
    dataBindings: (type === 'histogram' || type === 'box'
      ? [value]
      : [category, value]
    ).map(({ id }) => ({ datasetId: dataset.id, fieldId: id })),
    extensions: {
      [DATA_CHART_KEY]: {
        version: chartProfileVersion(type),
        type,
        palette: 'ocean',
      },
    },
  };
  return { dataset, category, value, node };
}

describe('chart field suggestions', () => {
  it('excludes JSON and lets a category and value use different numeric fields', () => {
    const { dataset, category, value } = fixture();
    const secondValue = field('Returns', 'number');
    const unsupported = field('Details', 'json');
    expect(chartFields({ ...dataset, fields: [unsupported, value] })).toEqual({
      categories: [],
      values: [],
    });
    expect(
      chartFields({ ...dataset, fields: [category, unsupported] }),
    ).toEqual({
      categories: [],
      values: [],
    });
    expect(chartFields(dataset)).toEqual({
      categories: [category],
      values: [value],
    });
    expect(
      chartFields({
        ...dataset,
        fields: [...dataset.fields, secondValue, unsupported],
      }),
    ).toEqual({
      categories: [category, value, secondValue],
      values: [value, secondValue],
    });
  });

  it.each([
    ['string', 'column'],
    ['boolean', 'column'],
    ['number', 'line'],
    ['date', 'line'],
  ] as const)('suggests %s categories use %s charts', (type, expected) => {
    expect(suggestChartType(field('Category', type))).toBe(expected);
  });

  it('offers numeric X/Y for scatter and a single numeric column for a histogram', () => {
    const { dataset, value } = fixture();
    expect(chartFields(dataset, 'scatter')).toEqual({
      categories: [],
      values: [],
    });
    expect(chartFields(dataset, 'histogram')).toEqual({
      categories: [],
      values: [value],
    });
    const second = field('Returns', 'number');
    dataset.fields.push(second, field('Dates', 'date'));
    expect(chartFields(dataset, 'scatter')).toEqual({
      categories: [value, second],
      values: [value, second],
    });
    expect(chartFields({ ...dataset, fields: [value] }, 'histogram')).toEqual({
      categories: [],
      values: [value],
    });
  });

  it('requires three numeric columns for bubble and radar', () => {
    const { dataset, category, value } = fixture('number');
    expect(chartFields(dataset, 'bubble').values).toEqual([]);
    expect(chartFields(dataset, 'radar').values).toEqual([]);
    const size = field('Population', 'number');
    dataset.fields.push(size, field('Date', 'date'));
    const numeric = [category, value, size];
    expect(chartFields(dataset, 'bubble')).toEqual({
      categories: numeric,
      values: numeric,
    });
    expect(chartFields(dataset, 'radar')).toEqual({
      categories: [],
      values: numeric,
    });
  });
});

describe('chart data projection', () => {
  it('reads the explicit chart settings and returns fresh data from the referenced source', () => {
    const { dataset, node, category, value } = fixture();
    expect(readChartSettings(node)).toEqual({
      type: 'line',
      palette: 'ocean',
      datasetId: dataset.id,
      categoryFieldId: category.id,
      valueFieldId: value.id,
      title: 'Orders by month',
    });
    const row = Object.freeze({ [category.id]: 'March', [value.id]: -12 });
    dataset.rows = [
      row,
      { [category.id]: 'February', [value.id]: null },
      { [category.id]: null, [value.id]: 0 },
      { [category.id]: 'March', [value.id]: 25.5 },
    ];
    expect(buildDataChart(node, [dataset])).toEqual({
      type: 'line',
      palette: 'ocean',
      title: 'Orders by month',
      categoryLabel: 'Month',
      valueLabel: 'Orders',
      points: [
        { label: 'March', value: -12 },
        { label: 'February', value: null },
        { label: '', value: 0 },
        { label: 'March', value: 25.5 },
      ],
      rowCount: 4,
    });

    const later = {
      ...dataset,
      fields: [category, { ...value, name: 'Units sold' }],
      rows: [{ ...row, [value.id]: 13 }, ...dataset.rows.slice(1)],
    };
    const projected = buildDataChart(node, [later]);
    expect(projected?.valueLabel).toBe('Units sold');
    expect(projected?.points[0]).toEqual({ label: 'March', value: 13 });
    expect(row[value.id]).toBe(-12);
    expect(node.content.text).toBe('Orders by month');
  });

  it('preserves scalar category labels and never plots nonfinite values', () => {
    const { dataset, node, category, value } = fixture('boolean');
    dataset.rows = [
      { [category.id]: false, [value.id]: Infinity },
      { [category.id]: true, [value.id]: -Number.MAX_VALUE },
    ];
    expect(buildDataChart(node, [dataset])?.points).toEqual([
      { label: 'false', value: null },
      { label: 'true', value: -Number.MAX_VALUE },
    ]);
  });

  it('bounds plotted rows and category labels while exposing the source row count', () => {
    const { dataset, node, category, value } = fixture();
    dataset.rows = Array.from({ length: MAX_CHART_ROWS + 5 }, (_, index) => ({
      [category.id]: String(index).padEnd(400, '-'),
      [value.id]: index,
    }));
    const chart = buildDataChart(node, [dataset]);
    expect(chart?.rowCount).toBe(MAX_CHART_ROWS + 5);
    expect(chart?.points).toHaveLength(MAX_CHART_ROWS);
    expect(chart?.points[0].label).toMatch(/^0-+…$/);
    expect(chart?.points[0].label.length).toBeLessThan(400);
    expect(chart?.points.at(-1)?.value).toBe(MAX_CHART_ROWS - 1);
    expect(dataset.rows[0][category.id]).toBe('0'.padEnd(400, '-'));
    dataset.rows[0][category.id] = `${'a'.repeat(254)}🚀 ends the label`;
    expect(buildDataChart(node, [dataset])?.points[0].label).toBe(
      `${'a'.repeat(254)}…`,
    );
  });

  it('does not project missing or incompatible data bindings', () => {
    const { dataset, node, category, value } = fixture();
    expect(buildDataChart(node, [])).toBeNull();
    expect(
      buildDataChart(node, [{ ...dataset, fields: [category] }]),
    ).toBeNull();
    expect(
      buildDataChart(node, [
        { ...dataset, fields: [{ ...category, type: 'json' }, value] },
      ]),
    ).toBeNull();
    expect(
      buildDataChart(node, [
        { ...dataset, fields: [category, { ...value, type: 'string' }] },
      ]),
    ).toBeNull();
    expect(readChartSettings({ ...node, dataBindings: [] })).toBeNull();
    expect(readChartSettings({ ...node, content: {} })).toBeNull();
    expect(readChartSettings({ ...node, kind: 'rectangle' })).toBeNull();
  });
});

describe('additional chart data projection', () => {
  function pie(rows: [Json, number | null][]) {
    const { dataset, node, category, value } = fixture('string', 'pie');
    dataset.rows = rows.map(([label, amount]) => ({
      [category.id]: label,
      [value.id]: amount,
    }));
    return buildDataChart(node, [dataset]);
  }

  it('keeps signed values and gaps for area charts', () => {
    const { dataset, node, category, value } = fixture('string', 'area');
    dataset.rows = [
      { [category.id]: 'September', [value.id]: 3 },
      { [category.id]: 'October', [value.id]: null },
      { [category.id]: 'November', [value.id]: -5 },
    ];
    const chart = buildDataChart(node, [dataset]);
    expect(chart?.type).toBe('area');
    expect(chart?.points).toEqual([
      { label: 'September', value: 3 },
      { label: 'October', value: null },
      { label: 'November', value: -5 },
    ]);
    expect(chart?.pie).toBeUndefined();
  });

  it('groups repeat categories and maintains finite pie shares for extreme values', () => {
    const max = Number.MAX_VALUE;
    expect(
      pie([
        ['Web', max],
        ['Desktop', max],
        ['Web', max],
        ['Zero', 0],
        ['Tiny', Number.MIN_VALUE],
        ['Invalid', Infinity],
        ['Empty', null],
        [null, max / 2],
      ])?.pie,
    ).toEqual({
      status: 'ready',
      slices: [
        { label: 'Web', share: 4 / 7 },
        { label: 'Desktop', share: 2 / 7 },
        { label: '', share: 1 / 7 },
        { label: 'Tiny', share: 0 },
      ],
    });
    expect(pie([['Small', Number.MIN_VALUE]])?.pie).toEqual({
      status: 'ready',
      slices: [{ label: 'Small', share: 1 }],
    });
  });

  it('ranks pie categories with stable ties and collects the tail in one slice', () => {
    const rows: [string, number][] = [
      ['Z', 1],
      ['X', 7],
      ['Y', 7],
      ['M', 6],
      ['N', 4],
      ['O', 3],
      ['P', 2],
      ['Z', 2],
    ];
    const result = pie(rows)?.pie;
    expect(result?.status).toBe('ready');
    if (result?.status !== 'ready') throw new Error('Missing pie slices');
    expect(result.slices.map(({ label }) => label)).toEqual([
      'X',
      'Y',
      'M',
      'N',
      'Z',
      '',
    ]);
    expect(result.slices.at(-1)).toEqual({
      label: '',
      grouped: true,
      share: expect.closeTo(5 / 32),
    });
    expect(
      result.slices.reduce((sum, { share }) => sum + share, 0),
    ).toBeCloseTo(1);

    const six = pie(rows.slice(0, 6))?.pie;
    expect(
      six?.status === 'ready' && six.slices.map(({ grouped }) => grouped),
    ).toEqual(Array.from({ length: 6 }));
  });

  it('keeps distinct categories whose shortened pie labels coincide', () => {
    const prefix = 'a'.repeat(255);
    expect(
      pie([
        [`${prefix} first`, 3],
        [`${prefix} second`, 2],
      ])?.pie,
    ).toEqual({
      status: 'ready',
      slices: [
        { label: `${prefix}…`, share: expect.closeTo(0.6) },
        { label: `${prefix}…`, share: expect.closeTo(0.4) },
      ],
    });
  });

  it('preserves original category order for equal aggregated integer totals', () => {
    const result = pie([
      ['B', 3],
      ['A', 1],
      ['A', 2],
      ['C', 5],
    ])?.pie;
    expect(result).toEqual({
      status: 'ready',
      slices: [
        { label: 'C', share: 5 / 11 },
        { label: 'B', share: 3 / 11 },
        { label: 'A', share: 3 / 11 },
      ],
    });
  });

  it('reports unplottable pie data and only considers the displayed rows', () => {
    expect(pie([])?.pie).toEqual({ status: 'empty' });
    expect(
      pie([
        ['None', null],
        ['Zero', 0],
      ])?.pie,
    ).toEqual({ status: 'empty' });
    expect(
      pie([
        ['Positive', 9],
        ['Negative', -1],
      ])?.pie,
    ).toEqual({
      status: 'negative',
    });
    const bounded = pie([
      ...Array.from({ length: MAX_CHART_ROWS }, (): [string, number] => [
        'Web',
        1,
      ]),
      ['Not shown', -1],
    ]);
    expect(bounded?.points).toHaveLength(MAX_CHART_ROWS);
    expect(bounded?.rowCount).toBe(MAX_CHART_ROWS + 1);
    expect(bounded?.pie).toEqual({
      status: 'ready',
      slices: [{ label: 'Web', share: 1 }],
    });
  });
});

describe('numeric chart data projection', () => {
  function histogram(samples: Json[]) {
    const { dataset, node, value } = fixture('string', 'histogram');
    dataset.fields = [value];
    dataset.rows = samples.map((sample) => ({ [value.id]: sample }));
    return buildDataChart(node, [dataset]);
  }

  it('projects finite X/Y pairs in source order and retains their row positions', () => {
    const { dataset, node, category, value } = fixture('number', 'scatter');
    dataset.rows = [
      { [category.id]: 30.5, [value.id]: -2 },
      { [category.id]: null, [value.id]: 7 },
      { [category.id]: -Number.MAX_VALUE, [value.id]: Number.MAX_VALUE },
      { [category.id]: 8, [value.id]: Infinity },
      { [category.id]: 0, [value.id]: Number.MIN_VALUE },
      ...Array.from({ length: MAX_CHART_ROWS - 5 }, () => ({
        [category.id]: null,
        [value.id]: null,
      })),
      { [category.id]: 9, [value.id]: 11 },
    ];
    expect(buildDataChart(node, [dataset])).toEqual({
      type: 'scatter',
      palette: 'ocean',
      title: 'Orders by month',
      categoryLabel: 'Month',
      valueLabel: 'Orders',
      rowCount: MAX_CHART_ROWS + 1,
      points: [],
      scatter: [
        { x: 30.5, y: -2, rowIndex: 0 },
        { x: -Number.MAX_VALUE, y: Number.MAX_VALUE, rowIndex: 2 },
        { x: 0, y: Number.MIN_VALUE, rowIndex: 4 },
      ],
    });
    expect(
      buildDataChart(node, [
        { ...dataset, fields: [{ ...category, type: 'string' }, value] },
      ]),
    ).toBeNull();
  });

  it('uses one numeric field and bins finite samples with an inclusive final bound', () => {
    const result = histogram([0, 2, null, 2, 4, '2', Infinity]);
    expect(result).toEqual({
      type: 'histogram',
      palette: 'ocean',
      title: 'Orders by month',
      categoryLabel: 'Orders',
      valueLabel: '',
      rowCount: 7,
      points: [],
      histogram: [
        { lower: 0, upper: 2, count: 1 },
        { lower: 2, upper: 4, count: 3 },
      ],
    });
    expect(histogram([0, 2, 4, 5, 6])?.histogram).toEqual([
      { lower: 0, upper: 2, count: 1 },
      { lower: 2, upper: 4, count: 1 },
      { lower: 4, upper: 6, count: 3 },
    ]);
    expect(histogram([null, Infinity])?.histogram).toEqual([]);
    expect(histogram([4, 4, 4, 4])?.histogram).toEqual([
      { lower: 4, upper: 4, count: 4 },
    ]);
  });

  it('caps the sample window and keeps the bins finite across numeric extremes', () => {
    const samples = Array.from({ length: MAX_CHART_ROWS }, (_, index) => index);
    const result = histogram([...samples, -100, 1000]);
    expect(result?.rowCount).toBe(MAX_CHART_ROWS + 2);
    expect(result?.histogram).toHaveLength(10);
    expect(result?.histogram?.[0].lower).toBe(0);
    expect(result?.histogram?.at(-1)?.upper).toBe(99);
    expect(result?.histogram?.reduce((sum, bin) => sum + bin.count, 0)).toBe(
      MAX_CHART_ROWS,
    );

    const max = Number.MAX_VALUE;
    expect(histogram([-max, -max / 2, 0, max])?.histogram).toEqual([
      { lower: -max, upper: 0, count: 2 },
      { lower: 0, upper: max, count: 2 },
    ]);
    const smallest = Number.MIN_VALUE;
    expect(histogram([-smallest, 0, smallest])?.histogram).toEqual([
      { lower: -smallest, upper: 0, count: 1 },
      { lower: 0, upper: smallest, count: 2 },
    ]);
    const next = 1 + Number.EPSILON;
    expect(histogram([1, next, next])?.histogram).toEqual([
      { lower: 1, upper: next, count: 3 },
    ]);
  });
});

describe('bubble and radar data projection', () => {
  it('keeps positive bubble sizes and complete numeric positions within the source window', () => {
    const {
      dataset,
      node,
      value: y,
      category: x,
    } = fixture('number', 'bubble');
    const size = field('Population', 'number');
    dataset.fields.push(size);
    node.dataBindings.push({ datasetId: dataset.id, fieldId: size.id });
    const row = (a: Json, b: Json, c: Json) => ({
      [x.id]: a,
      [y.id]: b,
      [size.id]: c,
    });
    dataset.rows = [
      row(4, -2, 1),
      row(1, 3, 0),
      row(2, 6, -8),
      row(null, 4, 3),
      row(0, 0, Number.MAX_VALUE),
      ...Array.from({ length: MAX_CHART_ROWS - 5 }, () =>
        row(null, null, null),
      ),
      row(10, 10, 4),
    ];
    const chart = buildDataChart(node, [dataset]);
    expect(chart?.rowCount).toBe(MAX_CHART_ROWS + 1);
    expect(chart?.bubble).toEqual({
      sizeLabel: 'Population',
      points: [
        { x: 4, y: -2, size: 1, rowIndex: 0 },
        { x: 0, y: 0, size: Number.MAX_VALUE, rowIndex: 4 },
      ],
      omittedRows: MAX_CHART_ROWS - 2,
    });
  });

  it('uses the saved radar axis order and caps complete, nonnegative source series', () => {
    const { dataset, node, category, value } = fixture('number', 'radar');
    const third = field('Support', 'number');
    dataset.fields.push(third);
    node.dataBindings = [third, value, category].map(({ id }) => ({
      datasetId: dataset.id,
      fieldId: id,
    }));
    const row = (a: Json, b: Json, c: Json) => ({
      [category.id]: a,
      [value.id]: b,
      [third.id]: c,
    });
    dataset.rows = [
      row(0, 4, 9),
      row(2, -1, 2),
      row(null, 3, 2),
      ...Array.from({ length: 7 }, (_, i) => row(i + 1, 8, 3)),
      ...Array.from({ length: MAX_CHART_ROWS - 10 }, () =>
        row(null, null, null),
      ),
      row(10, 10, 10),
    ];
    const chart = buildDataChart(node, [dataset]);
    expect(chart?.rowCount).toBe(MAX_CHART_ROWS + 1);
    expect(chart?.radar).toMatchObject({
      axes: ['Support', 'Orders', 'Month'],
      completeRows: 8,
      omittedRows: MAX_CHART_ROWS - 8,
    });
    expect(chart?.radar?.series).toHaveLength(MAX_RADAR_SERIES);
    expect(chart?.radar?.series[0]).toEqual({ rowIndex: 0, values: [9, 4, 0] });
    expect(chart?.radar?.series[1]).toEqual({ rowIndex: 3, values: [3, 8, 1] });
    expect(chart?.radar?.series.at(-1)?.rowIndex).toBe(7);
  });
});

describe('chart editor commands', () => {
  const now = '2026-11-26T12:00:00.000Z';

  function editor() {
    const history = new StudioHistory();
    const workbook = createProject('Workbook', () => crypto.randomUUID(), now);
    const document = workbook.documents[0];
    const page = document.pages[0];
    const { dataset, node, category, value } = fixture();
    dataset.rows = [{ [category.id]: 'March', [value.id]: -2 }];
    const project = synchronizeIndexes({ ...workbook, datasets: [dataset] });
    const insert = {
      type: 'insertChart' as const,
      id: node.id,
      layerId: page.layers[0].id,
      position: { x: 240, y: 160 },
      settings: readChartSettings(node)!,
    };
    return { history, project, document, page, dataset, insert };
  }

  it('binds scene data, rebinds the same chart, and keeps both changes in history', async () => {
    const { history, project, document, page, dataset, insert } = editor();
    const later = fixture('date');
    later.dataset.rows = [
      { [later.category.id]: '2026-11-25', [later.value.id]: 8 },
    ];
    const base = await history.addDataset(project, later.dataset, now);
    const created = history.execute(base, document.id, page.id, insert, now);
    const chartPage = created.documents[0].pages[0];
    const scene = buildScene(chartPage, [], created.datasets);
    expect(created.manifest.requiredFeatures).toContain(DATA_CHART_FEATURE);
    expect(pickNode(scene, insert.position)).toMatchObject({
      id: insert.id,
      editable: true,
      chart: { points: [{ label: 'March', value: -2 }] },
    });
    expect(() => history.removeDataset(created, dataset.id, now)).toThrow(
      'references',
    );

    const settings = {
      ...readChartSettings(later.node)!,
      title: 'November sales',
      palette: 'warm' as const,
    };
    const edited = history.execute(
      created,
      document.id,
      page.id,
      { type: 'updateChart', id: insert.id, settings },
      now,
    );
    expect(edited.documents[0].pages[0].nodes[0].geometry).toEqual(
      chartPage.nodes[0].geometry,
    );
    const undoUpdate = history.travel(
      edited,
      document.id,
      page.id,
      'undo',
      now,
    );
    expect(
      readChartSettings(undoUpdate.documents[0].pages[0].nodes[0]),
    ).toEqual(insert.settings);
    const undoInsert = history.travel(
      undoUpdate,
      document.id,
      page.id,
      'undo',
      now,
    );
    expect(undoInsert.documents[0].pages[0].nodes).toEqual([]);
    const redoInsert = history.travel(
      undoInsert,
      document.id,
      page.id,
      'redo',
      now,
    );
    const redoUpdate = history.travel(
      redoInsert,
      document.id,
      page.id,
      'redo',
      now,
    );
    const withoutOldData = history.removeDataset(redoUpdate, dataset.id, now);
    const reopened = await importProject(await exportProject(withoutOldData));
    const reopenedPage = reopened.documents[0].pages[0];
    expect(readChartSettings(reopenedPage.nodes[0])).toEqual(settings);
    expect(
      buildScene(reopenedPage, [], reopened.datasets).nodes[0].chart,
    ).toMatchObject({
      title: 'November sales',
      palette: 'warm',
      points: [{ label: '2026-11-25', value: 8 }],
    });
    expect(base.documents[0].pages[0].nodes).toEqual([]);
  });

  it('keeps history atomic on rejection and preserves bindings when duplicating a chart', () => {
    const { history, project, document, page, insert } = editor();
    expect(() =>
      history.execute(
        project,
        document.id,
        page.id,
        {
          ...insert,
          settings: {
            ...insert.settings,
            categoryFieldId: insert.settings.valueFieldId,
          },
        },
        now,
      ),
    ).toThrow();
    expect(() =>
      history.execute(
        project,
        document.id,
        page.id,
        {
          ...insert,
          settings: {
            ...insert.settings,
            type: 'unknown' as typeof insert.settings.type,
          },
        },
        now,
      ),
    ).toThrow();
    expect(history.status()).toEqual({ undo: 0, redo: 0 });
    expect(project.documents[0].pages[0].nodes).toEqual([]);
    const created = history.execute(project, document.id, page.id, insert, now);
    const next = applyEdit(
      created,
      document.id,
      page.id,
      {
        type: 'duplicate',
        ids: [insert.id],
        idMap: { [insert.id]: crypto.randomUUID() },
        offset: { x: 480, y: 0 },
      },
      now,
    );
    const [original, copy] = next.documents[0].pages[0].nodes;
    expect(readChartSettings(copy)).toEqual(readChartSettings(original));
    expect(copy.geometry.x).toBe(original.geometry.x + 480);
  });

  it('switches an existing scatter plot to a one-field histogram and restores both through history', async () => {
    const history = new StudioHistory();
    const workbook = createProject('Workbook', () => crypto.randomUUID(), now);
    const document = workbook.documents[0];
    const page = document.pages[0];
    const { dataset, node, category, value } = fixture('number', 'scatter');
    dataset.rows = [
      { [category.id]: 2, [value.id]: 5 },
      { [category.id]: 9, [value.id]: 12 },
    ];
    const project = synchronizeIndexes({ ...workbook, datasets: [dataset] });
    const scatterSettings = readChartSettings(node)!;
    const scattered = history.execute(
      project,
      document.id,
      page.id,
      {
        type: 'insertChart',
        id: node.id,
        layerId: page.layers[0].id,
        position: { x: 240, y: 160 },
        settings: scatterSettings,
      },
      now,
    );
    const histogramSettings = {
      type: 'histogram' as const,
      palette: 'ocean' as const,
      datasetId: dataset.id,
      valueFieldId: value.id,
      title: 'Order distribution',
    };
    const histogram = history.execute(
      scattered,
      document.id,
      page.id,
      { type: 'updateChart', id: node.id, settings: histogramSettings },
      now,
    );
    const chart = histogram.documents[0].pages[0].nodes[0];
    expect(chart.dataBindings).toEqual([
      { datasetId: dataset.id, fieldId: value.id },
    ]);
    expect(buildDataChart(chart, histogram.datasets)?.histogram).toEqual([
      { lower: 5, upper: 8.5, count: 1 },
      { lower: 8.5, upper: 12, count: 1 },
    ]);
    const undone = history.travel(histogram, document.id, page.id, 'undo', now);
    const prior = undone.documents[0].pages[0].nodes[0];
    expect(readChartSettings(prior)).toEqual(scatterSettings);
    expect(buildDataChart(prior, undone.datasets)?.scatter).toEqual([
      { x: 2, y: 5, rowIndex: 0 },
      { x: 9, y: 12, rowIndex: 1 },
    ]);
    const redone = history.travel(undone, document.id, page.id, 'redo', now);
    const reopened = await importProject(await exportProject(redone));
    expect(readChartSettings(reopened.documents[0].pages[0].nodes[0])).toEqual(
      histogramSettings,
    );
  });
});

describe('box plot', () => {
  const { dataset, node, value } = fixture('string', 'box');
  const plot = (values: Json[]) => {
    dataset.rows = values.map((sample) => ({ [value.id]: sample }));
    return buildDataChart(node, [dataset])?.box;
  };
  it('uses inclusive interpolated quartiles within the first hundred source rows', () => {
    expect(plot([9, 4, 15, null, 22, 6, 7, 11, 13])).toEqual({
      count: 8,
      min: 4,
      q1: 6.75,
      median: 10,
      q3: 13.5,
      max: 22,
    });
    expect(plot([null, '4', Infinity])).toBeUndefined();
    expect(plot([4])).toEqual({
      count: 1,
      min: 4,
      q1: 4,
      median: 4,
      q3: 4,
      max: 4,
    });
    expect(plot([...Array(99).fill(null), 6, 9])).toMatchObject({
      count: 1,
      max: 6,
    });
  });
  it('keeps finite order at the bounds and recalculates on edits', () => {
    expect(plot([5e-324, 1e-323])).toMatchObject({ q1: 5e-324, q3: 1e-323 });
    expect(plot([1, 1 + Number.EPSILON])?.q3).toBe(1 + Number.EPSILON);
    const n = Number.MAX_SAFE_INTEGER;
    expect(plot([-n, n - 1])?.median).toBe(-0.5);
    expect(plot([1 - n, n])?.median).toBe(0.5);
    expect(plot([5e-324, 1e-323])?.median).toBe(1e-323);
    const high = Number.MAX_VALUE;
    expect(plot([high, -high])).toMatchObject({
      min: -high,
      q1: -high / 2,
      median: 0,
      q3: high / 2,
      max: high,
    });
    expect(plot([-3, -2, -1])).toMatchObject({
      q1: -2.5,
      median: -2,
      q3: -1.5,
    });
    dataset.rows[1][value.id] = 1;
    expect(buildDataChart(node, [dataset])?.box?.median).toBe(-1);
  });
});
