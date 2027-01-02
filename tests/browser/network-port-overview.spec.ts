import { expect, test, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { download, waitForOffline } from './drawio-helpers';
import { equipmentRack } from '../fixtures/network-rack';
import { networkPage } from '../fixtures/network';
import { CONNECTION_KEY } from '../../packages/editor-core/src/index';
import {
  exportProject,
  NETWORK_KEY,
  networkDevice,
  type Project,
} from '../../packages/project/src/index';

async function setup(page: Page, project: Project) {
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
      name: 'Ports.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = page.getByRole('dialog', { name: 'Network properties' });
  const list = page.getByRole('dialog', { name: 'Port overview' });
  return {
    open: () => activateOfficeMenu(page, 'Format', 'Network properties'),
    dialog,
    button: dialog.getByRole('button', { name: 'Port overview' }),
    apply: dialog.getByRole('button', { name: 'Apply changes' }),
    name: dialog.getByRole('textbox', { name: 'Port name', exact: true }),
    list,
    rows: list.getByRole('listitem'),
    search: list.getByRole('searchbox'),
    status: (name: string) =>
      list
        .getByRole('group', { name: 'Port status' })
        .getByRole('button', { name, exact: true }),
    medium: list.getByRole('combobox', { name: 'Medium' }),
  };
}

test('repair a double assignment, rename the new port and undo both changes together offline', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  const project = equipmentRack();
  const { nodes, connections } = networkPage(project);
  const ports = networkDevice(nodes[1])!.ports;
  ports[0].medium = 'fiber';
  // The server already uses p1. The switch's own p1 is initially free.
  ports.push({ id: 'p1', name: 'LAN 02', patch: 'PP-A-102', medium: 'copper' });
  connections[1].extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p2' };
  connections[1].extensions[CONNECTION_KEY] = {
    version: 1,
    label: 'Backup link',
  };
  const {
    open,
    dialog,
    button,
    apply,
    name,
    list,
    rows,
    search,
    status,
    medium,
  } = await setup(page, project);
  const before = networkPage(await download(page));
  await open();
  await button.press('Enter');
  await expect(status('All ports')).toHaveAttribute('aria-pressed', 'true');
  await expect(status('All ports')).toContainText('3');
  await expect(status('Occupied ports')).toContainText('2');
  await expect(status('Multiple assignments')).toContainText('1');
  await status('Free ports').press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('LAN 02');
  await status('Multiple assignments').press('Enter');
  await medium.selectOption({ label: 'Fiber' });
  await search.fill('pp-a-101');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('LAN 01');
  await expect(rows).toContainText('#1');
  await expect(rows).toContainText('#2');
  await rows.getByRole('button', { name: /Backup link/ }).press('Enter');
  const item = dialog.getByRole('combobox', { name: 'Device or cable' });
  await expect(item).toBeFocused();
  await expect(item.locator('option:checked')).toContainText('Backup link');
  await dialog
    .getByRole('combobox', { name: 'Source port', exact: true })
    .selectOption({ label: 'LAN 02' });
  await button.press('Enter');
  await expect(search).toHaveValue('pp-a-101');
  await expect(status('Multiple assignments')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(medium.locator('option:checked')).toHaveText('Fiber');
  await expect(list).toContainText('No matching ports');
  await expect(status('Multiple assignments')).toContainText('0');
  await search.fill('backup link');
  await status('Occupied ports').press('Enter');
  await expect(rows).toHaveCount(0);
  await medium.selectOption({ label: 'Copper' });
  await expect(rows).toHaveCount(1);
  await rows.getByRole('button', { name: /LAN 02/ }).press('Enter');
  await expect(name.last()).toBeFocused();
  await expect(name.last()).toHaveValue('LAN 02');
  await name.last().fill('Backup LAN');
  await button.press('Enter');
  await expect(rows).toContainText('Backup LAN');
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const expected = structuredClone(before);
  networkDevice(expected.nodes[1])!.ports[1].name = 'Backup LAN';
  expected.connections[1].extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: 'p1',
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

test('page through ports at 200% without exposing protected cables or creating edits', async ({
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
  const { nodes, connections, layers } = networkPage(project);
  const ports = networkDevice(nodes[1])!.ports;
  for (let i = 2; i <= 6; i++) ports.push({ id: 'lan' + i, name: 'LAN 0' + i });
  networkDevice(nodes[6])!.ports.push({ id: 'hidden', name: 'Private port' });
  const hidden = connections[1];
  hidden.layerId = layers[1].id;
  hidden.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'lan6' };
  hidden.extensions[CONNECTION_KEY] = { version: 1, label: 'Private cable' };
  const { open, dialog, button, apply, name, list, rows, search, status } =
    await setup(page, project);
  await open();
  await button.press('Enter');
  await expect(rows).toHaveCount(6);
  await list.getByRole('button', { name: 'Next ports' }).press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Reserved by a protected cable');
  await expect(rows).not.toContainText('Private');
  const port = rows.getByRole('button');
  await expect(port).toHaveCount(1);
  await expect(port).toBeFocused();
  await expect(port).toContainText('LAN 06');
  expect(
    await list.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await search.fill('private');
  await expect(rows).toHaveCount(0);
  await search.fill('#2');
  await expect(rows).toHaveCount(0);
  await search.fill('lan 06');
  await status('Free ports').press('Enter');
  await expect(rows).toHaveCount(0);
  await status('Occupied ports').press('Enter');
  await port.press('Enter');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('LAN 06');
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeDisabled();
  await expect(apply).toBeDisabled();
  await name.fill('Pending name');
  await button.press('Enter');
  await expect(rows).toHaveCount(0);
  await search.fill('pending');
  await expect(rows).toContainText('Pending name');
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await open();
  await button.press('Enter');
  await expect(search).toHaveValue('');
  await expect(status('All ports')).toHaveAttribute('aria-pressed', 'true');
  await search.fill('lan 06');
  await expect(rows).toContainText('LAN 06');
});

test('bring a cable search hit to the front of a crowded port and keep other cables accessible', async ({
  page,
}) => {
  const project = equipmentRack();
  const { connections } = networkPage(project);
  for (const edge of [connections[1], connections[2]]) {
    edge.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p2' };
  }
  connections[2].extensions[CONNECTION_KEY] = { version: 1, label: 'Lab feed' };
  const { open, button, dialog, rows, search, status } = await setup(
    page,
    project,
  );
  await open();
  await button.press('Enter');
  await status('Multiple assignments').press('Enter');
  await expect(rows).toHaveCount(1);
  const links = rows.locator('.port-cables button');
  await expect(links).toHaveText(['#1', '#2']);
  await search.fill('lab feed');
  await expect(links).toHaveText(['#3 · Lab feed', '#1']);
  await rows.locator('summary').press('Enter');
  await expect(links).toHaveText(['#3 · Lab feed', '#1', '#2']);
  await rows.locator('summary').press('Enter');
  await search.fill('#3');
  await expect(links).toHaveText(['#3 · Lab feed', '#1']);
  await links.first().press('Enter');
  await expect(
    dialog
      .getByRole('combobox', { name: 'Device or cable' })
      .locator('option:checked'),
  ).toContainText('Lab feed');
});
