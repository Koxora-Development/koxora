import { expect, test, type Locator, type Page } from './download-test';
import { readFileSync } from 'node:fs';
import { importProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

function messagesFor(locale: 'en' | 'de'): Record<string, string> {
  return JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
}

async function saved(page: Page, messages: Record<string, string>) {
  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
}

async function openData(page: Page, messages: Record<string, string>) {
  await activateOfficeMenu(
    page,
    messages['office.menu.data'],
    messages['data.menu'],
  );
  return page.getByRole('dialog', {
    name: messages['data.title'],
    exact: true,
  });
}

async function startProject(page: Page, messages: Record<string, string>) {
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);
}

async function importData(
  data: Locator,
  messages: Record<string, string>,
  filename: string,
  csv: string,
) {
  await data
    .getByLabel(messages['data.importFile'], { exact: true })
    .setInputFiles({
      name: filename,
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
  await data
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    data.getByRole('combobox', {
      name: messages['data.selected'],
      exact: true,
    }),
  ).toBeVisible();
}

async function openChartChooser(page: Page, messages: Record<string, string>) {
  await activateOfficeMenu(
    page,
    messages['office.menu.insert'],
    messages['chart.insert'],
  );
  return page.getByRole('dialog', {
    name: messages['chart.insertTitle'],
    exact: true,
  });
}

async function archive(page: Page, messages: Record<string, string>) {
  await saved(page, messages);
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: messages['export.download'], exact: true })
    .click();
  return importProject(
    new Uint8Array(readFileSync((await (await pending).path())!)),
  );
}

test('inserting and double-clicking a chart retain dataset bindings through history and offline reopening', async ({
  page,
  context,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1440, height: 900 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'sales.csv',
    'Region,Day,Amount\nNorth,2026-11-25,8\nWest,2026-11-23,\nEast,2026-11-24,12',
  );
  await expect(
    data.getByRole('button', { name: 'Create chart…', exact: true }),
  ).toHaveCount(0);
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  await expect(
    chooser.getByRole('combobox', {
      name: messages['chart.type'],
      exact: true,
    }),
  ).toHaveValue('line');
  await expect(
    chooser
      .getByRole('combobox', { name: messages['data.selected'], exact: true })
      .locator('option:checked'),
  ).toHaveText('sales');
  await expect(
    chooser.getByText('Line chart · Amount by Day', { exact: true }),
  ).toBeVisible();
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  await expect(chooser).toHaveCount(0);

  const canvas = page.getByRole('region', {
    name: messages['canvas.navigation'],
    exact: true,
  });
  const chart = canvas.locator('svg[data-chart]');
  const title = chart.locator('[data-chart-title]');
  await expect(chart).toHaveAttribute('data-chart', 'line');
  await expect(title).toHaveText('Amount by Day');
  await expect(chart.locator('[data-chart-category]')).toHaveText([
    '2026-11-25',
    '2026-11-23',
    '2026-11-24',
  ]);
  await expect(chart.locator('[data-chart-point]')).toHaveCount(2);
  await expect(chart.locator('[data-chart-point="1"]')).toHaveCount(0);

  await canvas.locator('[data-node-id] > .scene-node').dblclick();
  const edit = page.getByRole('dialog', {
    name: messages['chart.edit'],
    exact: true,
  });
  await edit
    .getByRole('combobox', { name: messages['chart.category'], exact: true })
    .selectOption({ label: 'Region' });
  await edit
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption('column');
  await edit
    .getByRole('combobox', { name: messages['chart.palette'], exact: true })
    .selectOption('ocean');
  await edit
    .getByRole('textbox', { name: messages['chart.title'], exact: true })
    .fill('Regional sales');
  await edit
    .getByRole('button', { name: messages['chart.apply'], exact: true })
    .press('Enter');
  await expect(edit).toHaveCount(0);
  await expect(title).toHaveText('Regional sales');
  await expect(chart).toHaveAttribute('data-chart', 'column');
  await expect(chart).toHaveAttribute('data-chart-palette', 'ocean');
  await expect(chart.locator('[data-chart-category]')).toHaveText([
    'North',
    'West',
    'East',
  ]);
  await expect(chart.locator('[data-chart-column]')).toHaveCount(2);
  await expect(chart.locator('[data-chart-column="1"]')).toHaveCount(0);

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  await expect(title).toHaveText('Amount by Day');
  await expect(chart).toHaveAttribute('data-chart', 'line');
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  await expect(title).toHaveText('Regional sales');
  await expect(chart).toHaveAttribute('data-chart', 'column');

  await openData(page, messages);
  await data
    .getByRole('button', { name: messages['data.remove'], exact: true })
    .click();
  await data
    .getByRole('button', { name: messages['data.confirmRemove'], exact: true })
    .click();
  await expect(data.getByRole('alert')).toHaveText(
    messages['data.error.inUse'],
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  const before = await archive(page, messages);
  expect(before.manifest.requiredFeatures).toContain('data-charts-v1');
  expect(before.datasets).toHaveLength(1);
  const [dataset] = before.datasets;
  const node = before.documents[0].pages[0].nodes[0];
  expect(node.kind).toBe('data-chart');
  expect(node.dataBindings).toEqual(
    ['Region', 'Amount'].map((name) => ({
      datasetId: dataset.id,
      fieldId: dataset.fields.find((field) => field.name === name)!.id,
    })),
  );
  expect(node.extensions['org.koxora.chart']).toEqual({
    version: 1,
    type: 'column',
    palette: 'ocean',
  });

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          { once: true },
        ),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole('button', { name: messages['project.open'], exact: true })
    .click();
  await expect(title).toHaveText('Regional sales');
  await expect(chart).toHaveAttribute('data-chart-palette', 'ocean');
  const after = await archive(page, messages);
  expect(after.datasets).toEqual(before.datasets);
  expect(after.documents[0].pages[0].nodes).toEqual([node]);
});

test('a chart preview follows the chosen fields and style without saving a cancelled draft', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1440, height: 900 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'sales.csv',
    'Region,Team,Amount\nNorth,Gold,10\nSouth,Blue,30\nNorth,Blue,10',
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  const select = (key: string) =>
    chooser.getByRole('combobox', { name: messages[key], exact: true });
  const type = select('chart.type');
  const title = chooser.getByRole('textbox', {
    name: messages['chart.title'],
    exact: true,
  });
  const preview = chooser.locator('svg[data-chart]');
  const previewTitle = preview.locator('[data-chart-title]');
  await expect(
    chooser.getByRole('img', { name: messages['chart.preview'], exact: true }),
  ).toBeVisible();
  await expect(type.locator('option')).toHaveText(
    ['column', 'line', 'area', 'pie', 'histogram', 'box'].map(
      (kind) => messages[`chart.type.${kind}`],
    ),
  );
  await title.fill('Draft');
  await type.selectOption('histogram');
  await expect(preview).toHaveAttribute('data-chart', 'histogram');
  await expect(previewTitle).toHaveText('Draft');
  await chooser
    .getByRole('button', { name: messages['project.cancel'], exact: true })
    .click();
  await expect(chooser).toHaveCount(0);
  const cancelled = await archive(page, messages);
  expect(cancelled.documents[0].pages[0].nodes).toHaveLength(0);
  expect(cancelled.manifest.requiredFeatures).not.toContain('data-charts-v1');

  await openChartChooser(page, messages);
  await expect(preview).toHaveAttribute('data-chart', 'column');
  await expect(previewTitle).toHaveText('Amount by Region');
  await type.selectOption('pie');
  const labels = preview.locator('[data-chart-pie-label]');
  await expect(labels).toHaveText(['South', 'North']);
  await select('chart.category').selectOption({ label: 'Team' });
  await expect(select('chart.value').locator('option:checked')).toHaveText(
    'Amount',
  );
  await expect(labels).toHaveText(['Blue', 'Gold']);
  await expect(preview.locator('[data-chart-pie-share]')).toHaveText([
    '80%',
    '20%',
  ]);
  await expect(previewTitle).toHaveText('Amount by Team');
  await title.fill('Team sales');
  await select('chart.palette').selectOption('warm');
  await expect(preview).toHaveAttribute('data-chart-palette', 'warm');
  await expect(previewTitle).toHaveText('Team sales');
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  await expect(chooser).toHaveCount(0);
  const stored = await archive(page, messages);
  const [dataset] = stored.datasets;
  const [node] = stored.documents[0].pages[0].nodes;
  expect(node.content.text).toBe('Team sales');
  expect(node.extensions['org.koxora.chart']).toMatchObject({
    type: 'pie',
    palette: 'warm',
  });
  expect(node.dataBindings).toEqual(
    ['Team', 'Amount'].map((name) => ({
      datasetId: dataset.id,
      fieldId: dataset.fields.find((field) => field.name === name)!.id,
    })),
  );
});

test('pie shares follow stored data edits and area charts keep their typed dataset binding', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1440, height: 900 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'totals.csv',
    'Region,Amount\nNorth,10\nWest,45\nEast,\nNorth,5',
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  const canvas = page.getByRole('region', {
    name: messages['canvas.navigation'],
    exact: true,
  });
  const chart = canvas.locator('svg[data-chart]');
  await expect(chart).toHaveAttribute('data-chart', 'column');

  async function changeType(type: 'area' | 'pie') {
    await canvas.locator('[data-node-id] > .scene-node').dblclick();
    const edit = page.getByRole('dialog', {
      name: messages['chart.edit'],
      exact: true,
    });
    await edit
      .getByRole('combobox', { name: messages['chart.type'], exact: true })
      .selectOption(type);
    await edit
      .getByRole('button', { name: messages['chart.apply'], exact: true })
      .press('Enter');
    await expect(chart).toHaveAttribute('data-chart', type);
  }

  await changeType('pie');
  const labels = chart.locator('[data-chart-pie-label]');
  const shares = chart.locator('[data-chart-pie-share]');
  await expect(chart.locator('[data-chart-slice]')).toHaveCount(2);
  await expect(labels).toHaveText(['West', 'North']);
  await expect(shares).toHaveText(['75%', '25%']);

  async function editWest(from: string, to: string, checkInvalid = false) {
    await openData(page, messages);
    const row = data.getByRole('row').filter({
      has: page.getByRole('cell', { name: 'West', exact: true }),
    });
    const cell = row.getByRole('cell', { name: from, exact: true });
    await cell.press('Enter');
    const input = data.getByRole('textbox', {
      name: messages['data.cellValue'],
      exact: true,
    });
    const save = data.getByRole('button', {
      name: messages['data.cellSave'],
      exact: true,
    });
    if (checkInvalid) {
      await input.fill('invalid');
      await save.click();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await data
        .getByRole('button', { name: messages['data.saved'], exact: true })
        .press('Escape');
      await expect(cell).toBeFocused();
      await expect(input).toHaveCount(0);
      await cell.press('Enter');
    }
    await input.fill(to);
    await save.click();
    await expect(input).toHaveCount(0);
    await expect(
      row.getByRole('cell', { name: to, exact: true }),
    ).toBeVisible();
    await data
      .getByRole('button', { name: messages['office.close'], exact: true })
      .click();
  }

  await editWest('45', '5', true);
  await expect(labels).toHaveText(['North', 'West']);
  await expect(shares).toHaveText(['75%', '25%']);
  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  await expect(labels).toHaveText(['West', 'North']);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  await expect(labels).toHaveText(['North', 'West']);

  await editWest('5', '-5');
  await expect(
    chart.locator('[data-chart-pie-status="negative"]'),
  ).toBeVisible();
  await expect(chart.locator('[data-chart-slice]')).toHaveCount(0);
  await changeType('area');
  await expect(chart.locator('[data-chart-area]')).toHaveCount(1);
  await expect(chart.locator('[data-chart-point="2"]')).toHaveCount(0);
  const stored = await archive(page, messages);
  expect(stored.manifest.requiredFeatures).toContain('data-chart-types-v2');
  const node = stored.documents[0].pages[0].nodes[0];
  expect(node.extensions['org.koxora.chart']).toMatchObject({
    version: 2,
    type: 'area',
  });
  expect(node.dataBindings.map(({ datasetId }) => datasetId)).toEqual([
    stored.datasets[0].id,
    stored.datasets[0].id,
  ]);
  expect(stored.datasets[0].rows[1][node.dataBindings[1].fieldId]).toBe(-5);
});

test('German chart insertion opens import when empty and uses the chosen dataset on a narrow screen', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 650 });
  await startProject(page, messages);
  const empty = await openChartChooser(page, messages);
  await expect(
    empty.getByText(messages['data.noDatasets'], { exact: true }),
  ).toBeVisible();
  await empty
    .getByRole('button', {
      name: messages['chart.openProjectData'],
      exact: true,
    })
    .press('Enter');
  const data = page.getByRole('dialog', {
    name: messages['data.title'],
    exact: true,
  });
  await importData(
    data,
    messages,
    'regionen.csv',
    'Region,Wert\nNord,8\nSüd,12',
  );
  await data
    .getByRole('button', { name: messages['data.newImport'], exact: true })
    .click();
  const csv = [
    'Tag,Wert',
    ...Array.from({ length: 101 }, (_, i) => `2026-11-25,${i + 1}`),
  ].join('\n');
  await importData(data, messages, 'tage.csv', csv);
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  const chooser = await openChartChooser(page, messages);
  const datasets = chooser.getByRole('combobox', {
    name: messages['data.selected'],
    exact: true,
  });
  await expect(datasets.locator('option')).toHaveCount(2);
  await datasets.selectOption({ label: 'regionen' });
  await expect(
    chooser.getByRole('img', { name: messages['chart.preview'], exact: true }),
  ).toBeVisible();
  await expect(chooser.locator('svg[data-chart]')).toHaveAttribute(
    'data-chart',
    'column',
  );
  await expect(
    chooser.getByText('Säulendiagramm · Wert nach Region', { exact: true }),
  ).toBeVisible();
  await datasets.selectOption({ label: 'tage' });
  await expect(chooser.locator('svg[data-chart]')).toHaveAttribute(
    'data-chart',
    'line',
  );
  await expect(
    chooser.getByText('Liniendiagramm · Wert nach Tag', { exact: true }),
  ).toBeVisible();
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  const chart = page.locator('svg[data-chart="line"]');
  await expect(chart.locator('[data-chart-title]')).toHaveText('Wert nach Tag');
  await expect(chart.locator('[data-chart-point]')).toHaveCount(100);
  const preview = messages['data.chartPreviewRows']
    .replace('{shown}', '100')
    .replace('{total}', '101');
  await expect(chart.locator('[data-chart-preview]')).toHaveText(preview);
});

test('scatter uses numeric spacing and follows a file refresh without changing its bindings', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1440, height: 900 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'observations.csv',
    'Distance,Cost\n0,2\n1,4\n5,\n10,8',
  );
  const close = data.getByRole('button', {
    name: messages['office.close'],
    exact: true,
  });
  await close.click();

  const chooser = await openChartChooser(page, messages);
  await chooser
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption('scatter');
  await chooser
    .getByRole('combobox', { name: messages['chart.x'], exact: true })
    .selectOption({ label: 'Distance' });
  await chooser
    .getByRole('combobox', { name: messages['chart.y'], exact: true })
    .selectOption({ label: 'Cost' });
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  const chart = page.locator('svg[data-chart="scatter"]');
  const points = chart.locator('[data-chart-scatter-point]');
  await expect(points).toHaveCount(3);
  await expect(chart.locator('[data-chart-scatter-point="2"]')).toHaveCount(0);

  async function middlePosition() {
    const [first, middle, last] = await points.evaluateAll((elements) =>
      elements.map((element) => Number(element.getAttribute('cx'))),
    );
    return (middle - first) / (last - first);
  }

  expect(await middlePosition()).toBeCloseTo(0.1);
  const before = await archive(page, messages);
  const [dataset] = before.datasets;
  const [node] = before.documents[0].pages[0].nodes;
  expect(before.manifest.requiredFeatures).toContain('data-chart-types-v3');
  expect(node.extensions['org.koxora.chart']).toMatchObject({
    version: 3,
    type: 'scatter',
  });
  expect(node.dataBindings).toEqual(
    dataset.fields.map(({ id: fieldId }) => ({
      datasetId: dataset.id,
      fieldId,
    })),
  );

  await openData(page, messages);
  await data
    .getByRole('button', { name: messages['data.refresh'], exact: true })
    .click();
  await data.getByLabel(messages['data.file'], { exact: true }).setInputFiles({
    name: 'updated.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Distance,Cost\n0,7\n4,4\n10,12'),
  });
  await data
    .getByRole('button', { name: messages['data.refreshApply'], exact: true })
    .click();
  await close.click();
  await expect(chart.locator('[data-chart-scatter-point="2"]')).toHaveCount(1);
  expect(await middlePosition()).toBeCloseTo(0.4);
  const after = await archive(page, messages);
  expect(after.documents[0].pages[0].nodes[0].dataBindings).toEqual(
    node.dataBindings,
  );
  expect(after.datasets[0].fields).toEqual(dataset.fields);

  // The download can finish before the editor re-enables Undo.
  const undo = page.getByRole('button', {
    name: messages['editing.undo'],
    exact: true,
  });
  await expect(undo).toBeEnabled();
  await undo.press('Enter');
  await expect(chart.locator('[data-chart-scatter-point="3"]')).toHaveCount(1);
  expect(await middlePosition()).toBeCloseTo(0.1);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  await expect(chart.locator('[data-chart-scatter-point="2"]')).toHaveCount(1);
  expect(await middlePosition()).toBeCloseTo(0.4);

  const middle = points.nth(1);
  await expect(middle.locator('title')).toHaveText('Distance 4 · Cost 4');
  await middle.dblclick();
  await expect(
    page.getByRole('dialog', { name: messages['chart.edit'], exact: true }),
  ).toBeVisible();
});

test('German histogram accepts one numeric column and reopens offline with its bin counts', async ({
  page,
  context,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 650 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(data, messages, 'messwerte.csv', 'Dauer\n1\n1\n2\n3\n5\n5');
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  await expect(
    chooser.getByText(new RegExp(`^${messages['chart.type.histogram']} ·`)),
  ).toBeVisible();
  await expect(
    chooser.getByRole('option', {
      name: messages['chart.type.scatter'],
      exact: true,
    }),
  ).toHaveCount(0);
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  const chart = page.locator('svg[data-chart="histogram"]');
  const bins = chart.locator('[data-chart-histogram-bin]');
  await expect(bins).toHaveCount(3);
  await expect(chart.locator('[data-chart-axis="value"]')).toHaveText(
    messages['chart.frequency'],
  );
  async function counts() {
    return bins.evaluateAll((bars) =>
      bars.map((bar) => Number(bar.getAttribute('data-chart-count'))),
    );
  }
  expect(await counts()).toEqual([3, 1, 2]);
  const saved = await archive(page, messages);
  const [dataset] = saved.datasets;
  const [node] = saved.documents[0].pages[0].nodes;
  expect(node.extensions['org.koxora.chart']).toMatchObject({
    version: 3,
    type: 'histogram',
  });
  expect(node.dataBindings).toEqual([
    { datasetId: dataset.id, fieldId: dataset.fields[0].id },
  ]);

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          {
            once: true,
          },
        ),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole('button', { name: messages['project.open'], exact: true })
    .click();
  await expect(bins).toHaveCount(3);
  expect(await counts()).toEqual([3, 1, 2]);
});

test('bubble size follows its numeric binding and skips incomplete or nonpositive rows', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1440, height: 900 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'bubbles.csv',
    [
      'Depth,Cost,Volume,Alternate,Name',
      '2,0,4,16,First',
      '8,10,16,4,Second',
      '5,5,0,9,Zero size',
      '5,7,-2,3,Negative size',
      ',8,25,16,Missing Y',
      '9,9,,25,Missing size',
    ].join('\n'),
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  const chooser = await openChartChooser(page, messages);
  await chooser
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption({ label: messages['chart.type.bubble'] });
  await chooser
    .getByRole('combobox', { name: messages['chart.x'], exact: true })
    .selectOption({ label: 'Cost' });
  await chooser
    .getByRole('combobox', { name: messages['chart.y'], exact: true })
    .selectOption({ label: 'Depth' });
  await chooser
    .getByRole('combobox', { name: messages['chart.size'], exact: true })
    .selectOption({ label: 'Volume' });
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');

  const chart = page.locator('svg[data-chart="bubble"]');
  const points = chart.locator('[data-chart-bubble-point]');
  const rowIndices = () =>
    points.evaluateAll((elements) =>
      elements.map((element) =>
        Number(element.getAttribute('data-chart-bubble-point')),
      ),
    );
  await expect.poll(rowIndices).toEqual([1, 0]);
  const firstBubble = chart.locator('[data-chart-bubble-point="0"]');
  const secondBubble = chart.locator('[data-chart-bubble-point="1"]');
  const small = Number(await firstBubble.getAttribute('r'));
  const large = Number(await secondBubble.getAttribute('r'));
  expect(small).toBeGreaterThan(0);
  expect((large / small) ** 2).toBeCloseTo(4, 1);

  await firstBubble.dblclick();
  const edit = page.getByRole('dialog', {
    name: messages['chart.edit'],
    exact: true,
  });
  await edit
    .getByRole('combobox', { name: messages['chart.size'], exact: true })
    .selectOption({ label: 'Alternate' });
  await edit
    .getByRole('button', { name: messages['chart.apply'], exact: true })
    .press('Enter');
  await expect.poll(rowIndices).toEqual([5, 0, 2, 1, 3]);

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  await expect.poll(rowIndices).toEqual([1, 0]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  await expect.poll(rowIndices).toEqual([5, 0, 2, 1, 3]);

  const stored = await archive(page, messages);
  const [dataset] = stored.datasets;
  const [node] = stored.documents[0].pages[0].nodes;
  expect(stored.manifest.requiredFeatures).toContain('data-chart-types-v4');
  expect(node.extensions['org.koxora.chart']).toMatchObject({
    version: 4,
    type: 'bubble',
  });
  expect(node.dataBindings).toEqual(
    ['Cost', 'Depth', 'Alternate'].map((name) => ({
      datasetId: dataset.id,
      fieldId: dataset.fields.find((field) => field.name === name)!.id,
    })),
  );
});

test('German radar preserves axis order, renders six complete rows, and exports its polygons', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de' }),
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'metriken.csv',
    [
      'Tempo,Qualität,Preis,Reichweite,Komfort',
      '-1,2,3,4,5',
      '0,3,1,7,4',
      '2,3,,7,4',
      '1,4,4,3,1',
      '3,2,1,4,3',
      '4,5,3,5,2',
      '6,4,7,1,4',
      '2,5,6,6,7',
      '7,3,9,2,1',
    ].join('\n'),
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  const chooser = await openChartChooser(page, messages);
  await chooser
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption({ label: messages['chart.type.radar'] });
  const axis = (dialog: Locator, index: number) =>
    dialog.getByRole('combobox', {
      name: messages['chart.radarAxis'].replace('{index}', `${index}`),
      exact: true,
    });
  await expect(axis(chooser, 4)).toHaveCount(0);
  await axis(chooser, 1).selectOption({ label: 'Preis' });
  await axis(chooser, 2).selectOption({ label: 'Reichweite' });
  await axis(chooser, 3).selectOption({ label: 'Tempo' });
  await chooser
    .getByRole('button', { name: messages['chart.addRadarAxis'], exact: true })
    .click();
  await axis(chooser, 4).selectOption({ label: 'Komfort' });
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');

  const chart = page.locator('svg[data-chart="radar"]');
  const axes = chart.locator('[data-chart-radar-axis-label]');
  const series = chart.locator('[data-chart-radar-series]');
  const legend = [
    'Zeile 2',
    'Zeile 4',
    'Zeile 5',
    'Zeile 6',
    'Zeile 7',
    'Zeile 8',
  ];
  await expect(axes).toHaveText(['Preis', 'Reichweite', 'Tempo', 'Komfort']);
  await expect(series).toHaveCount(6);
  await expect(chart.locator('[data-chart-radar-legend]')).toHaveText(legend);

  await chart
    .locator('[data-chart-radar-point][data-chart-radar-row="3"]')
    .first()
    .dblclick();
  const edit = page.getByRole('dialog', {
    name: messages['chart.edit'],
    exact: true,
  });
  await edit
    .getByRole('button', {
      name: messages['chart.removeRadarAxis'].replace('{index}', '4'),
      exact: true,
    })
    .click();
  await expect(axis(edit, 4)).toHaveCount(0);
  await edit
    .getByRole('button', { name: messages['chart.apply'], exact: true })
    .press('Enter');
  const keptAxes = ['Preis', 'Reichweite', 'Tempo'];
  await expect(axes).toHaveText(keptAxes);

  const stored = await archive(page, messages);
  const [dataset] = stored.datasets;
  const [node] = stored.documents[0].pages[0].nodes;
  expect(stored.manifest.requiredFeatures).toContain('data-chart-types-v4');
  expect(node.extensions['org.koxora.chart']).toMatchObject({
    version: 4,
    type: 'radar',
  });
  expect(node.dataBindings).toEqual(
    keptAxes.map((name) => ({
      datasetId: dataset.id,
      fieldId: dataset.fields.find((field) => field.name === name)!.id,
    })),
  );

  await page.reload();
  await page
    .getByRole('button', { name: messages['project.open'], exact: true })
    .click();
  await expect(axes).toHaveText(keptAxes);
  await expect(chart.locator('[data-chart-radar-legend]')).toHaveText(legend);
  const polygonPoints = await series.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('points')),
  );

  await activateOfficeMenu(
    page,
    messages['office.menu.file'],
    messages['office.menu.export'],
    messages['office.menu.pageImage'],
  );
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('dialog', {
        name: messages['diagramExport.title'],
        exact: true,
      })
      .getByRole('button', {
        name: messages['diagramExport.confirm'],
        exact: true,
      })
      .click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.svg$/);
  const source = readFileSync((await download.path())!, 'utf8');
  const exported = await page.evaluate((source) => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    return {
      polygons: [...svg.querySelectorAll('polygon')].map((element) =>
        element.getAttribute('points'),
      ),
      labels: [...svg.querySelectorAll('text')].map(
        (element) => element.textContent,
      ),
    };
  }, source);
  expect(exported.polygons).toEqual(expect.arrayContaining(polygonPoints));
  expect(exported.labels).toEqual(expect.arrayContaining(legend));
});

test('chart tables are opt-in, script-free and limited to plotted values', async ({
  page,
  browser,
}) => {
  const messages = messagesFor('en');
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'values.csv',
    'Team,Amount,Note\nGold,10,PrivateNote\nBlue,30,SecretNote\nBlue,10,PrivateNote',
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  await chooser.locator('.chart-values summary').click();
  const table = chooser.locator('.chart-values table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await chooser
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption('pie');
  await expect(table.getByRole('cell')).toHaveText([
    'Blue',
    '80%',
    'Gold',
    '20%',
  ]);
  await chooser
    .getByRole('textbox', { name: messages['chart.title'], exact: true })
    .fill('Teams <script>test</script>');
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .click();
  await saved(page, messages);
  const viewer = await browser.newPage({ javaScriptEnabled: false });
  try {
    for (const enabled of [false, true]) {
      await activateOfficeMenu(page, 'File', 'Export', 'HTML…');
      const dialog = page.getByRole('dialog', { name: 'Export HTML' });
      const values = dialog.getByRole('checkbox', {
        name: messages['htmlExport.chartValues'],
      });
      await expect(values).not.toBeChecked();
      if (enabled) await values.check();
      const savedFile = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Save as HTML' }).click();
      const source = readFileSync((await (await savedFile).path())!, 'utf8');
      expect(source).not.toMatch(/PrivateNote|SecretNote|<script>/);
      await viewer.setContent(source);
      await expect(viewer.locator('table')).toHaveCount(Number(enabled));
      if (enabled) {
        await viewer.locator('summary').press('Enter');
        await expect(viewer.getByRole('cell')).toHaveText([
          'Blue',
          '80%',
          'Gold',
          '20%',
        ]);
        const filters = viewer.getByRole('group', {
          name: 'Show rows in the table',
        });
        await filters.getByRole('checkbox', { name: /Blue/ }).press('Space');
        await expect(viewer.getByRole('cell')).toHaveText(['Gold', '20%']);
        await filters.getByRole('checkbox', { name: /Gold/ }).press('Space');
        await expect(viewer.getByText('No rows selected')).toBeVisible();
        await expect(viewer.getByRole('cell')).toHaveCount(0);
        await viewer.getByRole('button', { name: 'Reset view' }).press('Enter');
        await expect(viewer.getByRole('cell')).toHaveCount(4);
      }
    }
  } finally {
    await viewer.close();
  }
});

test('Markdown measurements produce a saved box plot with the same accessible five-number summary offline', async ({
  page,
  context,
}) => {
  const messages = messagesFor('en');
  await startProject(page, messages);
  const data = await openData(page, messages);
  const file = data.getByLabel(messages['data.importFile'], { exact: true });
  await file.setInputFiles('docs/examples/lab-latency.md');
  await expect(data.getByText(messages['data.markdownSnapshot'])).toBeVisible();
  await file.setInputFiles({
    name: 'invalid.markdown',
    mimeType: 'text/markdown',
    buffer: Buffer.from('|A|\n|---|\n|bad|3|'),
  });
  await expect(data.getByText(messages['data.error.markdown'])).toBeVisible();
  await expect(
    data.getByRole('button', { name: messages['data.import'], exact: true }),
  ).toBeDisabled();
  await importData(
    data,
    messages,
    'lab-latency.md',
    readFileSync('docs/examples/lab-latency.md', 'utf8'),
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  await chooser
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption('box');
  const plot = page.locator('svg[data-chart="box"]');
  await expect(plot.locator('[data-chart-stat]')).toHaveText([
    '4',
    '6.75',
    '10',
    '13.5',
    '22',
  ]);
  await chooser.locator('.chart-values summary').click();
  await expect(
    chooser.locator('.chart-values table tbody td:nth-child(2)'),
  ).toHaveText(['4', '6.75', '10', '13.5', '22', '8']);
  await chooser
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  await expect(plot.locator('[data-chart-median]')).toHaveCount(1);
  const savedProject = await archive(page, messages);
  expect(savedProject.manifest.requiredFeatures).toContain(
    'data-chart-types-v5',
  );
  expect(savedProject.datasets[0].source.format).toBe('tsv');
  expect(savedProject.datasets[0].rows).toHaveLength(9);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await page
    .getByRole('button', { name: messages['project.open'], exact: true })
    .click();
  await expect(plot.locator('[data-chart-stat]')).toHaveText([
    '4',
    '6.75',
    '10',
    '13.5',
    '22',
  ]);
});

test('box plot keeps every figure visible with a long sample name and nearly equal measurements', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await startProject(page, messages);
  const data = await openData(page, messages);
  await importData(
    data,
    messages,
    'precise.md',
    '|' +
      'W'.repeat(100) +
      '|\n|---|\n|1.00000000000001|\n|1.00000000000002|\n|1.00000000000004|',
  );
  await data
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  const chooser = await openChartChooser(page, messages);
  await chooser
    .getByRole('combobox', { name: messages['chart.type'], exact: true })
    .selectOption('box');
  const chart = chooser.locator('svg[data-chart="box"]');
  await expect(chart.locator('[data-chart-sample-count]')).toHaveText(
    'Count 3',
  );
  await expect(chart.locator('[data-chart-stat]')).toHaveCount(5);
  const visible = await chart.evaluate((svg) => {
    const area = svg.getBoundingClientRect();
    const figures = Array.from(svg.querySelectorAll('[data-chart-stat]')).map(
      (t) => t.getBoundingClientRect(),
    );
    return figures.every(
      (a, i) =>
        a.left >= area.left &&
        a.right <= area.right &&
        a.top >= area.top &&
        a.bottom <= area.bottom &&
        figures
          .slice(i + 1)
          .every((b) => a.right <= b.left || a.bottom <= b.top),
    );
  });
  expect(visible).toBe(true);
});
