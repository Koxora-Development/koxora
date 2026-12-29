import { test, expect, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { download, waitForOffline } from './drawio-helpers';
import { equipmentRack } from '../fixtures/network-rack';
import { networkPage } from '../fixtures/network';
import { exportProject, networkDevice } from '../../packages/project/src/index';

async function setup(page: Page) {
  await page.goto('/');
  await waitForOffline(page);
  await page.context().setOffline(true);
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora')
    .setInputFiles({
      name: 'Rack.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(equipmentRack())),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = page.getByRole('dialog', {
    name: 'Network properties',
    exact: true,
  });
  const item = dialog.getByRole('combobox', {
    name: 'Device or cable',
    exact: true,
  });
  const open = async () => {
    await activateOfficeMenu(page, 'Format', 'Network properties');
    await item.selectOption({ index: 0 });
    await expect(item.locator('option:checked')).toContainText('Server A');
  };
  const button = dialog.getByRole('button', {
    name: 'Rack occupancy',
    exact: true,
  });
  const rack = page.getByRole('dialog', {
    name: 'Rack occupancy',
    exact: true,
  });
  return {
    dialog,
    item,
    open,
    button,
    rack,
    unit: rack.getByLabel('First unit (U)', { exact: true }),
    height: rack.getByLabel('Height (U)', { exact: true }),
    top: rack.getByLabel('Top unit (preview only)'),
    first: rack.getByRole('button', { name: /First available position/ }),
    stage: rack.getByRole('button', { name: 'Use position' }),
    apply: dialog.getByRole('button', { name: 'Apply changes' }),
  };
}

test('resolve a rack conflict, see pending edits and undo both placements together offline', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1400, height: 940 });
  const { dialog, item, open, button, rack, unit, top, first, stage, apply } =
    await setup(page);
  const before = networkPage(await download(page));
  await open();
  await button.press('Enter');
  await top.fill('20');
  const status = rack.getByRole('status');
  await expect(status).toContainText('9 U free');
  await expect(status).toContainText('Overlapping units · 2');
  await expect(
    rack.getByRole('listitem').filter({ hasText: 'U 6–7' }),
  ).toContainText('Core');
  await expect(
    rack.getByRole('listitem').filter({ hasText: 'U 13–14' }),
  ).toContainText('Reserved');
  await expect(rack).not.toContainText('Protected reserve');
  await expect(stage).toBeDisabled();
  await first.press('Enter');
  await expect(unit).toBeFocused();
  await expect(unit).toHaveValue('8');
  await expect(status).toContainText('7 U free');
  await expect(status).toContainText('Overlapping units · 0');
  await stage.press('Enter');
  await expect(button).toBeFocused();
  await expect(dialog.locator('.network-warnings')).toHaveCount(0);
  await item.selectOption({ index: 2 });
  await button.press('Enter');
  await expect(
    rack.getByRole('listitem').filter({ hasText: 'U 8–10' }),
  ).toContainText('Server A');
  await unit.fill('13');
  await expect(stage).toBeDisabled();
  await unit.fill('8');
  await expect(stage).toBeDisabled();
  await rack.getByRole('button', { name: /U 4–5/ }).press('Enter');
  await expect(unit).toHaveValue('4');
  await stage.press('Enter');
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const expected = structuredClone(before);
  networkDevice(expected.nodes[0])!.unit = 8;
  networkDevice(expected.nodes[2])!.unit = 4;
  expect(networkPage(await download(page))).toEqual(expected);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(networkPage(await download(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect(networkPage(await download(page))).toEqual(expected);
});

test('reject fragmented space and invalid numbers, preview another rack and cancel both dialogs at 200%', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 860 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  const { dialog, button, rack, unit, height, top, first, stage, apply, open } =
    await setup(page);
  await open();
  const original = dialog.getByLabel('First unit (U)', { exact: true });
  await button.press('Enter');
  const name = rack.getByLabel('Rack', { exact: true });
  const racks = rack.getByRole('combobox', { name: 'Racks on this page' });
  await name.fill('west');
  await expect(racks).toHaveValue('West');
  await expect(name).toHaveValue('west');
  await top.fill('1000');
  await expect(stage).toBeDisabled();
  await expect(first).toBeDisabled();
  await top.fill('7');
  await expect(rack.getByRole('status')).toContainText('No continuous space');
  await expect(first).toBeDisabled();
  await expect(stage).toBeDisabled();
  await top.fill('100');
  await height.fill('1e');
  await expect(first).toBeDisabled();
  await expect(stage).toBeDisabled();
  await height.fill('3');
  await unit.fill('99');
  await expect(stage).toBeDisabled();
  await unit.fill('98');
  await expect(stage).toBeEnabled();
  await height.fill('4');
  await expect(stage).toBeDisabled();
  await expect(rack.getByRole('button', { name: /U 8–10/ })).toBeDisabled();
  await top.fill('20');
  await rack.getByRole('button', { name: /U 17–20/ }).click();
  await expect(unit).toHaveValue('17');
  expect(
    await rack.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await expect(original).toHaveValue('5');
  await expect(apply).toBeDisabled();
  await button.press('Enter');
  await expect(top).toHaveValue('100');
  await rack
    .getByRole('combobox', { name: 'Racks on this page' })
    .selectOption({ label: 'East' });
  await first.press('Enter');
  await expect(unit).toHaveValue('3');
  await stage.press('Enter');
  await expect(original).toHaveValue('3');
  await expect(apply).toBeEnabled();
  await page.keyboard.press('Escape');
  await open();
  await expect(original).toHaveValue('5');
  await expect(dialog.getByLabel('Rack', { exact: true })).toHaveValue('West');
  await expect(apply).toBeDisabled();
});
