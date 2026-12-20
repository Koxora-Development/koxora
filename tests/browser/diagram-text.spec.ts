import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { importProject } from '../../packages/project/src/index';

const openImport = async (page: Page) => {
  await activateOfficeMenu(page, 'File', 'Import diagram from text');
  const dialog = page.getByRole('dialog', { name: 'Import diagram from text' });
  await expect(dialog).toBeVisible();
  return dialog;
};
async function save(page: Page, format: string) {
  await activateOfficeMenu(page, 'File', 'Export diagram structure');
  const dialog = page.getByRole('dialog', { name: 'Export diagram structure' });
  await dialog.getByRole('combobox').selectOption(format);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save as…' }).click();
  const file = await download;
  expect(file.suggestedFilename().endsWith('.' + format)).toBe(true);
  return readFileSync((await file.path())!, 'utf8');
}
test('preview, import, edit-ready storage and graph exports work locally on a large UML page', async ({
  page,
  context,
}) => {
  test.setTimeout(75000);
  await page.goto('/');
  const dialog = await openImport(page);
  await context.setOffline(true);
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/energy-campus.mmd');
  await expect(
    dialog.locator('svg.diagram-text-preview [data-node-id]'),
  ).toHaveCount(57);
  await expect(dialog.locator('[data-connection-id]')).toHaveCount(56);
  await dialog.getByRole('button', { name: 'New project' }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  const sheet = (
    await importProject(readFileSync((await (await download).path())!))
  ).documents[0].pages[0];
  expect(sheet.nodes.filter((n) => n.kind === 'table')).toHaveLength(57);
  expect(sheet.connections).toHaveLength(56);
  expect(await save(page, 'mmd')).toContain('Campus o-- Building');
  expect(await save(page, 'dot')).toContain('arrowtail=odiamond');
  expect(JSON.parse(await save(page, 'json')).edges).toHaveLength(56);
});
test('bad input cannot replace a project or reuse a previous preview and DOT has explicit confirmation', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openImport(page);
  const source = dialog.locator('textarea'),
    create = dialog.getByRole('button', { name: 'New project' });
  await source.fill('classDiagram\nA <|-- B');
  await expect(dialog.locator('[data-endpoint-marker=triangle]')).toHaveCount(
    1,
  );
  await source.fill('classDiagram\nclick A href "https://example.org"');
  await expect(create).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText('line 2');
  await dialog.getByRole('combobox').selectOption('dot');
  await source.fill('digraph G { a -> b; b -> c; }');
  await expect(create).toBeEnabled();
  await create.click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(
    page.locator('.interactive-canvas [data-connection-id]').first(),
  ).toBeVisible();
  expect(await save(page, 'md')).toBe('# a\n## b\n### c\n');
  await openImport(page);
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/release-plan.mmd');
  await expect(dialog.locator('.diagram-text-preview')).toBeVisible();
  await expect(dialog.locator('.diagram-text-preview')).toContainText(
    'Release review',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await save(page, 'md')).toBe('# a\n## b\n### c\n');
});
