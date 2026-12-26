import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { parseSql } from '../../packages/editor-core/src/sql-ddl';
const sample = 'docs/examples/enrollment.sql';
const dialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Import SQL schema…' });
async function open(page: Page) {
  await activateOfficeMenu(page, 'File', 'Import', 'SQL schema…');
  await expect(dialog(page)).toBeVisible();
  return dialog(page);
}
async function preview(page: Page) {
  await dialog(page)
    .getByRole('button', { name: 'Preview', exact: true })
    .press('Enter');
}
async function save(page: Page) {
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await activateOfficeMenu(page, 'File', 'Export', 'Diagram structure…');
  const dialog = page.getByRole('dialog', { name: 'Export diagram structure' });
  await dialog.getByRole('combobox').selectOption('sql');
  const text = await dialog.getByRole('textbox').inputValue();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save as…' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.sql$/u);
  expect(readFileSync((await file.path())!, 'utf8')).toBe(text);
  return parseSql(text);
}
test('local SQL preview, relationship change, undo and reopen stay editable offline', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1550, height: 1000 });
  await page.goto('/');
  const modal = await open(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.context().setOffline(true);
  await modal.getByLabel('Local file').setInputFiles(sample);
  await preview(page);
  await expect(modal.getByRole('status')).toContainText(
    'Tables 3 · Foreign keys 2',
  );
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('sql-import.png') });
  await modal.getByRole('button', { name: 'New project' }).press('Enter');
  await expect(modal).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    3,
  );
  await expect(
    page.locator('.interactive-canvas [data-connection-id]'),
  ).toHaveCount(2);
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('sql-entities.png') });
  const initial = parseSql(readFileSync(sample, 'utf8'));
  expect(await save(page)).toEqual(initial);
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  const code = page.getByRole('textbox', { name: 'Page code', exact: true });
  const source = await code.inputValue(),
    json = JSON.parse(source);
  json.shapes[2].regions.cells[0][0] = 'New course';
  json.shapes[2].regions.cells[1][0] = 'code';
  json.connections[1].label = 'C1 → C1';
  await code.fill(JSON.stringify(json, null, 2));
  await expect(code).toHaveAttribute('aria-invalid', 'false');
  await code.press('Tab');
  const edited = await save(page);
  expect(edited[0].references[1]).toEqual({
    columns: ['campus_id'],
    table: 'New course',
    target: ['code'],
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await save(page)).toEqual(initial);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    3,
  );
  expect(await save(page)).toEqual(initial);
});
test('failed file and pasted SQL cannot replace the last drawing or commit a partial schema', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const modal = await open(page);
  const source = modal.getByRole('textbox');
  const create = modal.getByRole('button', { name: 'New project' });
  await source.fill('CREATE TABLE a(x INT);');
  await preview(page);
  await expect(create).toBeEnabled();
  for (const text of [
    'CREATE TABLE a(x INT); DROP TABLE a;',
    'CREATE TABLE a(x INT REFERENCES missing(id));',
    'CREATE TABLE a(x INT, x INT);',
  ]) {
    await source.fill(text);
    await expect(create).toBeDisabled();
    await preview(page);
    await expect(modal.getByRole('alert')).toBeVisible();
    await expect(create).toBeDisabled();
  }
  await modal.getByLabel('Local file').setInputFiles({
    name: 'invalid.sql',
    mimeType: 'application/sql',
    buffer: Buffer.from([255, 254, 1]),
  });
  await expect(modal.getByRole('alert')).toContainText('UTF-8');
  await source.press('Escape');
  const confirm = page.getByRole('dialog', { name: 'Unsaved editor draft' });
  await confirm.getByRole('button', { name: 'Cancel' }).press('Enter');
  await modal.getByLabel('Local file').setInputFiles(sample);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(source).toHaveValue('CREATE TABLE a(x INT, x INT);');
  await modal.getByRole('button', { name: 'Cancel' }).press('Enter');
  await confirm.getByRole('button', { name: 'Discard draft' }).press('Enter');
  await expect(modal).toHaveCount(0);
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
});
