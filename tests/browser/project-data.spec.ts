import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { importProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

function messagesFor(locale: 'en' | 'de'): Record<string, string> {
  return JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
}

function saved(page: Page, messages: Record<string, string>) {
  return expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
}

async function openData(page: Page, messages: Record<string, string>) {
  await activateOfficeMenu(
    page,
    messages['office.menu.data'],
    messages['data.menu'],
  );
  const dialog = page.getByRole('dialog', {
    name: messages['data.title'],
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function exportArchive(page: Page, messages: Record<string, string>) {
  await saved(page, messages);
  const pending = page.waitForEvent('download');
  await activateOfficeMenu(
    page,
    messages['office.menu.file'],
    messages['export.saveAs'],
  );
  const bytes = readFileSync((await (await pending).path())!);
  const project = await importProject(new Uint8Array(bytes));
  await saved(page, messages);
  return { bytes, project };
}

test('CSV import infers types, preserves overridden source text and round-trips project data', async ({
  page,
  browser,
  baseURL,
}) => {
  const messages = messagesFor('en');
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const data = [
    '\ufeffID;Amount;Raw amount;Active;Day;Note',
    '001;12,50;12,50;true;2026-01-02;"Überblick\nneeds; review"',
    '002;-4,25;-4,25;false;2026-01-03;"quote ""inside"""',
  ].join('\r\n');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    dialog
      .getByRole('button', { name: messages['data.chooseFile'], exact: true })
      .click(),
  ]);
  await chooser.setFiles({
    name: 'transactions.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(data),
  });
  const rawAmount = dialog.getByRole('combobox', {
    name: messages['data.columnType'].replace('{name}', 'Raw amount'),
    exact: true,
  });
  await expect(rawAmount).toHaveValue('number');
  await rawAmount.selectOption('string');
  const datasetName = 'Reviewed transactions';
  await dialog
    .getByRole('textbox', { name: messages['data.name'], exact: true })
    .fill(datasetName);
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    dialog.getByRole('cell', { name: '001', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  expect((await exportArchive(page, messages)).project.datasets).toEqual([]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  const archive = await exportArchive(page, messages);
  expect(archive.project.datasets).toHaveLength(1);
  const [dataset] = archive.project.datasets;
  expect(dataset.title).toBe(datasetName);
  expect(dataset.fields.map(({ name, type }) => [name, type])).toEqual([
    ['ID', 'string'],
    ['Amount', 'number'],
    ['Raw amount', 'string'],
    ['Active', 'boolean'],
    ['Day', 'date'],
    ['Note', 'string'],
  ]);
  expect(
    dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['001', 12.5, '12,50', true, '2026-01-02', 'Überblick\nneeds; review'],
    ['002', -4.25, '-4,25', false, '2026-01-03', 'quote "inside"'],
  ]);

  const context = await browser.newContext({ baseURL });
  try {
    const fresh = await context.newPage();
    await fresh.goto('/');
    await activateOfficeMenu(
      fresh,
      messages['office.menu.file'],
      messages['project.import'],
    );
    await fresh
      .getByRole('dialog')
      .getByLabel(messages['project.import'], { exact: true })
      .setInputFiles({
        name: 'data.koxora',
        mimeType: 'application/zip',
        buffer: archive.bytes,
      });
    await saved(fresh, messages);
    const recovered = await openData(fresh, messages);
    const activeDataset = recovered.getByRole('combobox', {
      name: messages['data.selected'],
      exact: true,
    });
    await expect(activeDataset.locator('option:checked')).toHaveText(
      datasetName,
    );
    await expect(
      recovered.getByRole('cell', { name: '12,50', exact: true }),
    ).toBeVisible();
    await recovered
      .getByRole('button', { name: messages['data.remove'], exact: true })
      .click();
    await expect(activeDataset.locator('option:checked')).toHaveText(
      datasetName,
    );
    await recovered
      .getByRole('button', {
        name: messages['data.confirmRemove'],
        exact: true,
      })
      .click();
    await recovered
      .getByRole('button', { name: messages['office.close'], exact: true })
      .click();
    expect((await exportArchive(fresh, messages)).project.datasets).toEqual([]);
  } finally {
    await context.close();
  }
});

test('Data handles CSV and recent projects stay reachable at 200% scale', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 390, height: 650 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'File', exact: true })
    .click();
  const file = page.getByRole('menu', { name: 'File', exact: true });
  await expect(
    file.getByRole('menuitem', { name: /dataset|tabular/i }),
  ).toHaveCount(0);
  const recentTrigger = file.getByRole('menuitem', {
    name: 'Recent projects',
    exact: true,
  });
  await recentTrigger.hover();
  const recentProject = page
    .getByRole('menu', { name: 'Recent projects', exact: true })
    .getByRole('menuitem', { name: 'Untitled project', exact: true });
  await expect(recentProject).toBeVisible();
  await recentTrigger.click();
  await expect(recentProject).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(recentTrigger).toBeFocused();
  await page.keyboard.press('Escape');

  await activateOfficeMenu(page, 'Data');
  await expect(
    page
      .getByRole('menu', { name: 'Data', exact: true })
      .getByRole('menuitem', { name: 'Export dataset as CSV…', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');

  const data = page.getByRole('dialog', { name: 'Project data', exact: true });
  const importCsv = async (name: string, value: string) => {
    await expect(
      data.getByRole('button', { name: 'Choose file…', exact: true }),
    ).toBeVisible();
    await expect(
      data.getByRole('combobox', { name: 'Dataset', exact: true }),
    ).toHaveCount(0);
    await data
      .getByLabel('CSV, TSV, XLSX or ODS file', { exact: true })
      .setInputFiles({
        name,
        mimeType: 'text/csv',
        buffer: Buffer.from(value),
      });
    await data
      .getByRole('button', { name: 'Import dataset', exact: true })
      .click();
    await data.getByRole('button', { name: 'Close', exact: true }).click();
    await saved(page, messages);
  };

  await activateOfficeMenu(page, 'Data', 'Import dataset…');
  await importCsv('result.csv', 'City,Count\n"Berlin, DE",2\nMünchen,-4');
  await activateOfficeMenu(page, 'Data', 'Import dataset…');
  await importCsv('comparison.csv', 'City,Count\nHamburg,1');

  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Data', exact: true })
    .click();
  await page
    .getByRole('menu', { name: 'Data', exact: true })
    .getByRole('menuitem', { name: 'Export dataset as CSV…', exact: true })
    .click();

  const csv = page.getByRole('dialog', { name: 'Export dataset', exact: true });
  const datasets = csv.getByRole('combobox', { name: 'Dataset', exact: true });
  await expect(datasets.getByRole('option')).toHaveCount(2);
  await datasets.selectOption({ label: 'result' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    csv.getByRole('button', { name: 'Export CSV', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('koxora-result.csv');
  expect(readFileSync((await download.path())!, 'utf8')).toBe(
    '\ufeff"City","Count"\r\n"Berlin, DE","2"\r\n"München","-4"\r\n',
  );
  await expect(csv).toHaveCount(0);

  await activateOfficeMenu(page, 'Data', 'Export dataset as CSV…');
  await expect(csv).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(csv).toHaveCount(0);

  await openData(page, messages);
  await data
    .getByRole('combobox', { name: 'Dataset', exact: true })
    .selectOption({ label: 'comparison' });
  await data.getByRole('button', { name: 'Export CSV…', exact: true }).click();
  await expect(datasets.locator('option:checked')).toHaveText('comparison');
});

test('German TSV import rejects malformed data and closing a corrected preview leaves the project unchanged', async ({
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
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const file = dialog.getByLabel(messages['data.file'], { exact: true });
  const delimiter = dialog.getByRole('combobox', {
    name: messages['data.delimiter'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'invalid.tsv',
    mimeType: 'text/tab-separated-values',
    buffer: Buffer.from('Region\tAnzahl\n"Ende fehlt\t1'),
  });
  await delimiter.selectOption('\t');
  await expect(dialog.getByRole('alert')).toBeVisible();
  const importButton = dialog.getByRole('button', {
    name: messages['data.import'],
    exact: true,
  });
  await expect(importButton).toBeDisabled();

  const header = dialog.getByRole('checkbox', {
    name: messages['data.header'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'long-header.tsv',
    mimeType: 'text/tab-separated-values',
    buffer: Buffer.from(`${'X'.repeat(4097)}\tAnzahl\nNord\t1`),
  });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(importButton).toBeDisabled();
  await header.uncheck();
  await expect(importButton).toBeEnabled();

  await file.setInputFiles({
    name: 'regions.tsv',
    mimeType: 'text/tab-separated-values',
    buffer: Buffer.from('Nord\t1\nSüd\t2'),
  });
  await header.uncheck();
  await expect(
    dialog.getByRole('cell', { name: 'Nord', exact: true }),
  ).toBeVisible();
  await expect(importButton).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect((await exportArchive(page, messages)).project.datasets).toEqual([]);
});

test('imports a LibreOffice worksheet and refreshes its bound chart from CSV in one history step', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);

  const dialog = await openData(page, messages);
  const file = dialog.getByLabel(messages['data.file'], { exact: true });
  const worksheet = dialog.getByRole('combobox', {
    name: messages['data.worksheet'],
    exact: true,
  });
  const close = dialog.getByRole('button', {
    name: messages['office.close'],
    exact: true,
  });
  await file.setInputFiles('tests/assets/sales-worksheets.ods');
  await expect(worksheet.locator('option:checked')).toHaveText('Cover');
  await worksheet.selectOption({ label: 'Sales East' });
  await expect(
    dialog.getByRole('cell', { name: '0012', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    dialog.getByRole('combobox', {
      name: messages['data.selected'],
      exact: true,
    }),
  ).toBeVisible();
  await close.click();

  await activateOfficeMenu(
    page,
    messages['office.menu.data'],
    messages['data.chartMenu'],
  );
  await page
    .getByRole('dialog', { name: messages['chart.insertTitle'], exact: true })
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  const chart = page.locator('svg[data-chart]');
  await expect(chart).toBeVisible();
  const categories = chart.locator('[data-chart-category]');
  await expect(categories).toHaveText([
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
  ]);
  const { project: before } = await exportArchive(page, messages);
  const [original] = before.datasets;
  expect(original.source).toMatchObject({
    format: 'ods',
    worksheet: 'Sales East',
  });
  expect(original.fields.map(({ type }) => type)).toEqual([
    'string',
    'number',
    'boolean',
    'date',
    'string',
  ]);
  expect(
    original.rows.map((row) => original.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['München', 12.5, true, '2026-11-24', '0012'],
    ['Berlin', 9, false, '2026-11-25', '0023'],
    ['Bremen', -3, true, '2026-11-26', '0034'],
  ]);

  await openData(page, messages);
  const refresh = dialog.getByRole('button', {
    name: messages['data.refresh'],
    exact: true,
  });
  const apply = dialog.getByRole('button', {
    name: messages['data.refreshApply'],
    exact: true,
  });
  await refresh.click();
  await file.setInputFiles({
    name: 'new-sales.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Region,Amount,Active,Day,Code\nDresden,21,false,2026-11-27,0045\nKiel,17,true,2026-11-28,0056',
    ),
  });
  await expect(
    dialog.getByRole('cell', { name: 'Dresden', exact: true }),
  ).toBeVisible();
  await apply.click();
  await close.click();
  await expect(categories).toHaveText(['2026-11-27', '2026-11-28']);

  const { project: after } = await exportArchive(page, messages);
  const [updated] = after.datasets;
  expect(after.datasets).toHaveLength(1);
  expect(updated.id).toBe(original.id);
  expect(updated.title).toBe(original.title);
  expect(updated.fields).toEqual(original.fields);
  expect(updated.source).toMatchObject({ format: 'csv', header: true });
  expect(
    updated.rows.map((row) => updated.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['Dresden', 21, false, '2026-11-27', '0045'],
    ['Kiel', 17, true, '2026-11-28', '0056'],
  ]);
  expect(after.documents[0].pages[0].nodes[0].dataBindings).toEqual(
    before.documents[0].pages[0].nodes[0].dataBindings,
  );
  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  await expect(categories).toHaveText([
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
  ]);
  expect((await exportArchive(page, messages)).project.datasets).toEqual([
    original,
  ]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');
  await expect(categories).toHaveText(['2026-11-27', '2026-11-28']);
  expect((await exportArchive(page, messages)).project.datasets).toEqual([
    updated,
  ]);
});

test('German refresh rejects an incompatible header and preserves the saved rows after cancellation', async ({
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
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await saved(page, messages);
  const dialog = await openData(page, messages);
  const file = dialog.getByLabel(messages['data.file'], { exact: true });
  await file.setInputFiles({
    name: 'bestellungen.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Region,Menge\nNord,1'),
  });
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await dialog
    .getByRole('button', { name: messages['data.refresh'], exact: true })
    .click();
  const apply = dialog.getByRole('button', {
    name: messages['data.refreshApply'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'neue-bestellungen.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Menge,Region\n2,Süd'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(
    messages['data.error.refreshSchema'],
  );
  await expect(apply).toBeDisabled();
  await file.setInputFiles({
    name: 'neue-bestellungen.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Region,Menge\nSüd,2'),
  });
  await expect(apply).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(
    dialog.getByRole('cell', { name: 'Nord', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const { project } = await exportArchive(page, messages);
  expect(
    project.datasets.map(({ fields, rows }) =>
      rows.map((row) => fields.map(({ id }) => row[id])),
    ),
  ).toEqual([[['Nord', 1]]]);
});
