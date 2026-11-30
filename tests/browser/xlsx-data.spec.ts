import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { importProject } from '../../packages/project/src/index';

// The deflated workbook has two populated sheets, one empty sheet, shared and
// inline strings, native booleans, styled dates, and formulas with and without caches.
const fixture = 'tests/assets/sales-worksheets.xlsx';

function messagesFor(locale: 'en' | 'de'): Record<string, string> {
  return JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
}

async function waitForSave(page: Page, messages: Record<string, string>) {
  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
}

async function chooseMenuItem(page: Page, menu: string, item: string) {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: menu, exact: true })
    .press('Enter');
  await page
    .getByRole('menu', { name: menu, exact: true })
    .getByRole('menuitem', { name: item, exact: true })
    .press('Enter');
}

async function startImport(page: Page, messages: Record<string, string>) {
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['start.blank'], exact: true })
    .click();
  await waitForSave(page, messages);
  await chooseMenuItem(
    page,
    messages['office.menu.file'],
    messages['data.menu'],
  );
  return page.getByRole('dialog', {
    name: messages['data.title'],
    exact: true,
  });
}

async function exportArchive(page: Page, messages: Record<string, string>) {
  await waitForSave(page, messages);
  const pending = page.waitForEvent('download');
  const exp = page.getByRole('button', {
    name: messages['project.export'],
    exact: true,
  });
  await exp.click();
  const path = await (await pending).path();
  await expect(exp).toBeEnabled();
  return importProject(new Uint8Array(readFileSync(path!)));
}

test('imports typed XLSX values from a selected worksheet and retains chart bindings in the project archive', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.setViewportSize({ width: 1280, height: 850 });
  const dialog = await startImport(page, messages);
  await dialog
    .getByLabel(messages['data.file'], { exact: true })
    .setInputFiles(fixture);
  const worksheet = dialog.getByRole('combobox', {
    name: messages['data.worksheet'],
    exact: true,
  });
  await expect(worksheet.locator('option:checked')).toHaveText('Cover');
  await expect(
    dialog.getByRole('cell', { name: 'Cover note', exact: true }),
  ).toBeVisible();
  await worksheet.selectOption({ label: 'Sales East' });
  await expect(
    dialog.getByText(messages['data.spreadsheetValues'], { exact: true }),
  ).toBeVisible();
  for (const [name, type] of [
    ['Region', 'string'],
    ['Amount', 'number'],
    ['Active', 'boolean'],
    ['Day', 'date'],
    ['Code', 'string'],
  ]) {
    await expect(
      dialog.getByRole('combobox', {
        name: messages['data.columnType'].replace('{name}', name),
        exact: true,
      }),
    ).toHaveValue(type);
  }
  await expect(
    dialog.getByRole('cell', { name: 'Bremen', exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('textbox', { name: messages['data.name'], exact: true })
    .fill('Reviewed sales');
  await dialog
    .getByRole('button', { name: messages['data.import'], exact: true })
    .click();
  await expect(
    dialog
      .getByRole('combobox', { name: messages['data.selected'], exact: true })
      .locator('option:checked'),
  ).toHaveText('Reviewed sales');
  await dialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .press('Enter');
  expect((await exportArchive(page, messages)).datasets).toEqual([]);
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .press('Enter');

  await chooseMenuItem(
    page,
    messages['office.menu.insert'],
    messages['chart.insert'],
  );
  const chart = page.getByRole('dialog', {
    name: messages['chart.insertTitle'],
    exact: true,
  });
  await expect(
    chart
      .getByRole('combobox', { name: messages['data.selected'], exact: true })
      .locator('option:checked'),
  ).toHaveText('Reviewed sales');
  await chart
    .getByRole('button', { name: messages['chart.insertConfirm'], exact: true })
    .press('Enter');
  await expect(page.locator('svg[data-chart]')).toBeVisible();

  const project = await exportArchive(page, messages);
  expect(project.datasets).toHaveLength(1);
  const [dataset] = project.datasets;
  expect(dataset.title).toBe('Reviewed sales');
  expect(dataset.source).toMatchObject({
    format: 'xlsx',
    worksheet: 'Sales East',
  });
  expect(dataset.fields.map(({ name, type }) => [name, type])).toEqual([
    ['Region', 'string'],
    ['Amount', 'number'],
    ['Active', 'boolean'],
    ['Day', 'date'],
    ['Code', 'string'],
  ]);
  expect(
    dataset.rows.map((row) => dataset.fields.map(({ id }) => row[id])),
  ).toEqual([
    ['München', 12.5, true, '2026-11-24', '0012'],
    ['Berlin', null, false, '2026-11-25', '0023'],
    ['Bremen', -3, true, '2026-11-26', '0034'],
  ]);
  const chartNode = project.documents
    .flatMap(({ pages }) => pages.flatMap(({ nodes }) => nodes))
    .find(({ kind }) => kind === 'data-chart');
  expect(chartNode?.dataBindings).toHaveLength(2);
  expect(chartNode?.dataBindings.map(({ datasetId }) => datasetId)).toEqual([
    dataset.id,
    dataset.id,
  ]);
  expect(chartNode?.dataBindings[1]?.fieldId).toBe(dataset.fields[1].id);
});

test('German XLSX import recovers from invalid and empty selections and leaves the project unchanged after cancellation', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de' }),
    ),
  );
  const dialog = await startImport(page, messages);
  const file = dialog.getByLabel(messages['data.file'], { exact: true });
  const confirm = dialog.getByRole('button', {
    name: messages['data.import'],
    exact: true,
  });
  await file.setInputFiles({
    name: 'invalid.xlsx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('Not a workbook'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(
    messages['data.error.xlsx'],
  );
  await expect(confirm).toHaveCount(0);

  await file.setInputFiles(fixture);
  const worksheet = dialog.getByRole('combobox', {
    name: messages['data.worksheet'],
    exact: true,
  });
  await expect(worksheet).toBeVisible();
  await worksheet.selectOption({ label: 'Empty' });
  await expect(dialog.getByRole('alert')).toHaveText(
    messages['data.error.emptyWorksheet'],
  );
  await expect(confirm).toBeDisabled();

  await worksheet.selectOption({ label: 'Sales East' });
  await expect(
    dialog.getByRole('cell', { name: 'München', exact: true }),
  ).toBeVisible();
  await expect(confirm).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect((await exportArchive(page, messages)).datasets).toEqual([]);
});
