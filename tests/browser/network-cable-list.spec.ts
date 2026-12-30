import { expect, test, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { download, waitForOffline } from './drawio-helpers';
import { equipmentRack } from '../fixtures/network-rack';
import { networkPage } from '../fixtures/network';
import {
  exportProject,
  NETWORK_KEY,
  networkDevice,
} from '../../packages/project/src/index';

async function setup(page: Page, project = equipmentRack()) {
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
      name: 'Wiring.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = page.getByRole('dialog', { name: 'Network properties' });
  const button = dialog.getByRole('button', {
    name: 'Cable list',
    exact: true,
  });
  const list = page.getByRole('dialog', { name: 'Cable list', exact: true });
  return {
    open: () => activateOfficeMenu(page, 'Format', 'Network properties'),
    dialog,
    item: dialog.getByRole('combobox', { name: 'Device or cable' }),
    name: dialog.getByRole('textbox', { name: 'Port name', exact: true }),
    apply: dialog.getByRole('button', { name: 'Apply changes' }),
    button,
    list,
    rows: list.getByRole('listitem'),
    status: list.getByRole('status'),
    search: list.getByRole('searchbox', {
      name: 'Find a cable, device, port or patch panel',
    }),
    filter: list.getByRole('combobox', { name: 'Show' }),
  };
}

test('trace a patch panel, inspect a shared port and undo both changes together offline', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  const {
    open,
    dialog,
    item,
    name,
    apply,
    button,
    list,
    rows,
    status,
    search,
    filter,
  } = await setup(page);
  const before = networkPage(await download(page));
  await open();
  await button.press('Enter');
  await expect(status).toHaveText('1–4 of 4 connections');
  await filter.selectOption({ label: 'Missing port assignments' });
  await expect(rows).toHaveCount(3);
  await search.fill('pp-a-101');
  await expect(list).toContainText('No matching cables');
  await filter.selectOption({ label: 'All cables' });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Server A');
  await expect(rows).toContainText('SFP+ 1');
  await rows.getByRole('button', { name: /Core.*LAN 01/ }).press('Enter');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('LAN 01');
  await dialog.getByLabel('Patch panel mapping').fill('PP-B-201');
  await button.press('Enter');
  await expect(search).toHaveValue('pp-a-101');
  await expect(rows).toHaveCount(0);
  await search.fill('#2');
  await rows.getByRole('button', { name: /^#2/ }).press('Enter');
  await expect(item).toBeFocused();
  await expect(item.locator('option:checked')).toContainText('Backup');
  const speed = dialog.getByLabel('Speed (Mbit/s)', { exact: true });
  await speed.fill('0');
  await button.press('Enter');
  await expect(rows).toContainText('Speed (Mbit/s) · 0');
  await expect(list.getByRole('alert')).toContainText(
    'Correct invalid entries',
  );
  await expect(filter.locator('option[value=cableWarnings]')).toHaveJSProperty(
    'disabled',
    true,
  );
  await page.keyboard.press('Escape');
  await speed.fill('');
  await dialog
    .getByRole('combobox', { name: 'Source port', exact: true })
    .selectOption({ label: 'LAN 01' });
  await button.press('Enter');
  await filter.selectOption({ label: 'Cables with warnings' });
  await search.fill('');
  await expect(rows).toHaveCount(2);
  await expect(rows).toContainText(['#1', '#2']);
  await expect(rows).toContainText(['PP-B-201', 'PP-B-201']);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const expected = structuredClone(before);
  const port = networkDevice(expected.nodes[1])!.ports[0];
  port.patch = 'PP-B-201';
  expected.connections[1].extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: port.id,
  };
  expect(networkPage(await download(page))).toEqual(expected);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(networkPage(await download(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect(networkPage(await download(page))).toEqual(expected);
});

test('page through editable cables and jump repeatedly to the last switch port at 200%', async ({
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
  const project = equipmentRack();
  const { nodes, connections } = networkPage(project);
  const ports = networkDevice(nodes[1])!.ports;
  for (let i = 2; i <= 24; i++)
    ports.push({ id: 'lan' + i, name: 'LAN ' + String(i).padStart(2, '0') });
  // The eighth cable ends on a protected device and must stay out of results.
  for (const [from, to] of [
    [0, 2],
    [0, 3],
    [1, 3],
    [1, 6],
  ]) {
    connections.push({
      ...structuredClone(connections[1]),
      id: crypto.randomUUID(),
      sourceId: nodes[from].id,
      targetId: nodes[to].id,
    });
  }
  connections[6].extensions[NETWORK_KEY] = { version: 1, sourcePort: 'lan24' };
  const {
    open,
    dialog,
    item,
    button,
    name,
    apply,
    list,
    status,
    rows,
    search,
  } = await setup(page, project);
  await open();
  await item.selectOption({ index: 1 });
  const portSearch = dialog.getByRole('searchbox', {
    name: 'Find a port, patch panel or cable',
  });
  await portSearch.fill('LAN 01');
  await button.press('Enter');
  await expect(status).toHaveText('1–6 of 7 connections');
  await expect(rows).toHaveCount(6);
  await list.getByRole('button', { name: 'Next connections' }).press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('#7');
  await expect(rows.getByRole('button', { name: /^#7/ })).toBeFocused();
  expect(
    await list.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  const jump = rows.getByRole('button', { name: /Core.*LAN 24/ });
  await jump.press('Enter');
  await expect(portSearch).toHaveValue('');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('LAN 24');
  await expect(
    dialog.getByRole('button', { name: /LAN 24/, pressed: true }),
  ).toBeVisible();
  await button.press('Enter');
  await search.fill('Protected reserve');
  await expect(rows).toHaveCount(0);
  await search.fill('lan 24');
  await jump.press('Enter');
  await expect(name).toBeFocused();
  await expect(apply).toBeDisabled();
  await name.fill('Spare');
  await button.press('Enter');
  await expect(rows).toHaveCount(0);
  await search.fill('spare');
  await expect(rows).toContainText('#7');
  await rows.getByRole('button', { name: /^#7/ }).press('Escape');
  await expect(button).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await open();
  await button.press('Enter');
  await expect(search).toHaveValue('');
  await search.fill('lan 24');
  await expect(jump).toBeVisible();
});
