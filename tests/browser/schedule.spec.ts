import { readFileSync } from 'node:fs';
import { test, expect, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { scheduleTasks } from '../../packages/editor-core/src/diagram-gantt';

async function open(page: Page) {
  await page.setViewportSize({ width: 1520, height: 940 });
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.context().setOffline(true);
  await activateOfficeMenu(page, 'File', 'Import', 'Diagram from text…');
  const dialog = page.getByRole('dialog', { name: 'Import diagram from text' });
  await dialog
    .getByLabel('Local file')
    .setInputFiles('docs/examples/campus-schedule.mmd');
  await dialog.getByRole('button', { name: 'New project' }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  await page.locator('.source-toolbar select').selectOption('mmd');
  await page.getByRole('button', { name: 'Edit schedule' }).press('Enter');
  return page.getByRole('dialog', { name: 'Edit schedule' });
}
const source = (page: Page) =>
  page.getByRole('textbox', { name: 'Diagram source' });
test('moving an upstream task previews the whole chain before one undo and persists through an offline restart', async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const modal = await open(page);
  const review = modal.getByRole('button', { name: 'Preview', exact: true });
  const apply = modal.getByRole('button', { name: 'Apply changes' });
  await modal.getByLabel('End or duration').fill('7d');
  await expect(apply).toBeDisabled();
  await review.press('Enter');
  await expect(modal.locator('.schedule-moved')).toHaveCount(5);
  await expect(modal.locator('.schedule-moved').last()).toContainText(
    '2027-04-06',
  );
  await expect(modal.getByRole('status')).toContainText('2027-04-15');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('preview.png') });
  await apply.press('Enter');
  await expect(modal).toHaveCount(0);
  await expect(source(page)).toHaveValue(/2027-03-26, 7d/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(source(page)).toHaveValue(/2027-03-26, 2d/);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(source(page)).toHaveValue(/2027-03-26, 7d/);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.locator('.interactive-canvas')).toContainText('2027-04-06');
  await activateOfficeMenu(page, 'File', 'Export', 'Diagram structure…');
  const dialog = page.getByRole('dialog', { name: 'Export diagram structure' });
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save as…' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.mmd$/u);
  expect(scheduleTasks(readFileSync((await file.path())!, 'utf8'))[4].end).toBe(
    '2027-04-06',
  );
});
test('a cycle, a missing task or an invalid date prevents committing a previous preview', async ({
  page,
}) => {
  const modal = await open(page);
  const start = modal.getByLabel('Start or predecessors');
  const preview = modal.getByRole('button', { name: 'Preview', exact: true });
  await start.fill('2027-03-30');
  await preview.press('Enter');
  const apply = modal.getByRole('button', { name: 'Apply changes' });
  await expect(apply).toBeEnabled();
  for (const [input, pattern] of [
    ['after gate', /circular/],
    ['after unknown', /unknown task/],
    ['2027-02-29', /date or duration/],
  ] as const) {
    await start.fill(input);
    await expect(apply).toBeDisabled();
    await preview.press('Enter');
    await expect(modal.getByRole('alert')).toHaveText(pattern);
    await expect(apply).toBeDisabled();
  }
  await modal.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(source(page)).toHaveValue(/2027-03-26, 2d/);
  await expect(page.locator('.interactive-canvas')).toContainText('2027-04-01');
});
test('a predecessor change stays visible when both finish dates are identical', async ({
  page,
}) => {
  const modal = await open(page);
  await modal.getByRole('combobox').selectOption('3');
  await modal.getByLabel('Start or predecessors').fill('after cable');
  await modal
    .getByRole('button', { name: 'Preview', exact: true })
    .press('Enter');
  const expressions = modal.locator('.project-data-cell-editor');
  await expect(expressions.locator('s')).toContainText('after cable config');
  await expect(expressions.locator('strong')).toContainText('after cable, 1d');
  await modal.getByRole('button', { name: 'Apply changes' }).press('Enter');
  await expect(source(page)).toHaveValue(/test, after cable, 1d/);
});
