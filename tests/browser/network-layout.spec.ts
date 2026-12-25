import { test, expect } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { campusNetwork } from '../fixtures/network';
import { exportProject } from '../../packages/project/src/index';

test('offline network layout preview can be cancelled or applied with the keyboard and undone once', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 1400, height: 940 });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora')
    .setInputFiles({
      name: 'Campus.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(campusNetwork())),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  const field = page.getByRole('textbox', { name: 'Page code', exact: true });
  const start = await field.inputValue();
  const open = () => activateOfficeMenu(page, 'Format', 'Arrange network');
  await open();
  const dialog = page.getByRole('dialog', { name: 'Arrange network' });
  await expect(dialog.locator('svg [data-node-id]')).toHaveCount(6);
  await expect(
    dialog.locator('dt').filter({ hasText: 'Cable crossings' }).locator('..'),
  ).toContainText('3 → 0');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('network.png') });
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue(start);
  await open();
  await dialog.getByRole('button', { name: 'Apply changes' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(field).not.toHaveValue(start);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(field).toHaveValue(start);
});
