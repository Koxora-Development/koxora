import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import {
  confirm,
  download,
  load,
  open,
  waitForOffline,
} from './drawio-helpers';
import {
  NETWORK_FEATURE,
  networkCable,
  networkDevice,
} from '../../packages/project/src/index';

const campus = readFileSync('docs/examples/network-devices.drawio');

async function equipment(page: Page) {
  await page.goto('/');
  await waitForOffline(page);
  await page.context().setOffline(true);
  const preview = await open(page);
  await load(page, campus);
  await confirm(page).click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = page.getByRole('dialog', { name: 'Network properties' });
  const item = dialog.getByRole('combobox', {
    name: 'Device or cable',
    exact: true,
  });
  const properties = async () => {
    await activateOfficeMenu(page, 'Format', 'Network properties');
    await item.selectOption({ index: 1 });
    await expect(item.locator('option:checked')).toContainText('Distribution');
  };
  await properties();
  const button = (name: string) =>
    dialog.getByRole('button', { name, exact: true });
  const series = page.getByRole('dialog', { name: 'Numbered ports' });
  return {
    dialog,
    item,
    properties,
    button,
    series,
    start: button('Numbered ports'),
    first: series.getByLabel('First port name'),
    patch: series.getByLabel('First patch panel port (optional)'),
    count: series.getByLabel('Number of ports'),
    insert: series.getByRole('button', { name: 'Insert series' }),
    apply: button('Apply changes'),
    name: dialog.getByRole('textbox', { name: 'Port name', exact: true }),
    filter: dialog.getByRole('searchbox'),
    rows: dialog.locator('.network-socket'),
    cables: dialog.locator('.network-wire select'),
  };
}

test('map 24 switch ports, rename by patch reference and recover the same cable IDs offline', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const {
    dialog,
    start,
    series,
    patch,
    insert,
    rows,
    cables,
    name,
    filter,
    apply,
    button,
  } = await equipment(page);
  await start.press('Enter');
  await patch.fill('PP-A-101');
  await series.getByRole('combobox', { name: 'Medium' }).selectOption('copper');
  await series.getByLabel('Speed (Mbit/s)').fill('1000');
  await expect(series.locator('li').last()).toContainText('LAN 24');
  await expect(series.locator('li').last()).toContainText('PP-A-124');
  await insert.press('Enter');
  await expect(rows).toHaveCount(8);
  await cables.first().selectOption({ label: 'LAN 01' });
  await cables.last().selectOption({ label: 'LAN 24' });
  await filter.fill('pp-a-124');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('#3 · Fiber');
  await rows.first().press('Enter');
  await expect(name).toBeFocused();
  await expect(button('Remove')).toBeDisabled();
  await name.fill('Backup NAS');
  await expect(cables.last().locator('option:checked')).toHaveText(
    'Backup NAS',
  );
  await filter.fill('fiber');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Backup NAS');
  await rows.first().press('Enter');
  await cables.last().selectOption({ label: 'LAN 02' });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('LAN 02');
  await cables.last().selectOption({ label: 'Backup NAS' });
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const original = await download(page);
  const [first, other] = original.documents[0].pages;
  const ports = networkDevice(first.nodes[1])!.ports;
  expect(ports).toHaveLength(24);
  expect(new Set(ports.map((p) => p.id)).size).toBe(24);
  for (const [i, port] of ports.entries())
    expect(port).toMatchObject({
      name: i === 23 ? 'Backup NAS' : 'LAN ' + String(i + 1).padStart(2, '0'),
      patch: 'PP-A-' + (101 + i),
      medium: 'copper',
      speed: 1000,
    });
  expect(networkCable(first.connections[0])).toEqual({
    version: 1,
    targetPort: ports[0].id,
  });
  expect(networkCable(first.connections[1])).toBeUndefined();
  expect(networkCable(first.connections[2])).toEqual({
    version: 1,
    sourcePort: ports[23].id,
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await download(page);
  expect(undone.manifest.requiredFeatures).not.toContain(NETWORK_FEATURE);
  expect(undone.documents[0].pages[1]).toEqual(other);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect((await download(page)).documents[0].pages).toEqual([first, other]);
});

test('reject the complete conflicting range and cancel it without losing earlier edits', async ({
  page,
}) => {
  const {
    dialog,
    item,
    series,
    start,
    first,
    count,
    patch,
    insert,
    apply,
    button,
    name,
    cables,
    properties,
  } = await equipment(page);
  await button('Add port').press('Enter');
  await name.fill('lan 19');
  await cables.first().selectOption({ label: 'lan 19' });
  await start.press('Enter');
  await expect(series.getByRole('status')).toContainText('LAN 19');
  await expect(insert).toBeDisabled();
  await count.fill('18');
  await expect(insert).toBeEnabled();
  await patch.fill('PP-B-');
  await expect(insert).toBeDisabled();
  await patch.fill('PP-B-009');
  await first.fill('Gi1/0/01');
  await series.getByLabel('Speed (Mbit/s)').fill('1e');
  await expect(insert).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(series).toHaveCount(0);
  await expect(start).toBeFocused();
  await expect(name).toHaveValue('lan 19');
  await expect(cables.first().locator('option:checked')).toHaveText('lan 19');
  // A platform dismissal (e.g. mobile Back) also leaves the staged edits intact.
  await start.press('Enter');
  await series.evaluate((el: HTMLDialogElement) => {
    if (typeof el.requestClose === 'function') el.requestClose();
    else el.dispatchEvent(new Event('cancel', { cancelable: true }));
  });
  await expect(series).toHaveCount(0);
  await expect(start).toBeFocused();
  await expect(name).toHaveValue('lan 19');
  await expect(cables.first().locator('option:checked')).toHaveText('lan 19');
  await start.press('Enter');
  await first.fill('Gi1/0/01');
  await insert.press('Enter');
  await expect(cables.first().locator('option')).toHaveCount(26);
  await item.selectOption({ index: 0 });
  await expect(name).toHaveCount(0);
  await item.selectOption({ index: 1 });
  await expect(cables.first().locator('option:checked')).toHaveText('lan 19');
  await expect(apply).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await properties();
  await expect(cables.first()).toBeDisabled();
  await expect(apply).toBeDisabled();
});

test('browse a full switch at 200%, remove its last unused port and add a single replacement', async ({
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
  const {
    dialog,
    series,
    start,
    first,
    count,
    insert,
    filter,
    rows,
    cables,
    apply,
    button,
    name,
  } = await equipment(page);
  await start.press('Enter');
  await first.fill('Port 001');
  await count.fill('257');
  await expect(insert).toBeDisabled();
  await count.fill('256');
  await expect(series.locator('li').last()).toContainText('Port 256');
  expect(
    await series.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await insert.press('Enter');
  await expect(start).toBeDisabled();
  await expect(button('Add port')).toBeDisabled();
  await expect(rows).toHaveCount(8);
  await button('Next ports').press('Enter');
  await expect(rows.first()).toContainText('Port 009');
  await button('Previous ports').press('Enter');
  await expect(rows.first()).toContainText('Port 001');
  await cables.first().selectOption({ label: 'Port 255' });
  await filter.fill('Port 256');
  await rows.first().press('Enter');
  await button('Remove').press('Enter');
  await expect(rows).toHaveCount(0);
  await expect(start).toBeEnabled();
  await button('Add port').press('Enter');
  await expect(name).toBeFocused();
  await name.fill('port 001');
  await expect(apply).toBeDisabled();
  await expect(rows.last()).toContainText('Check port');
  await name.fill('SFP+ 01');
  await expect(cables.first().locator('option:checked')).toHaveText('Port 255');
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 960 });
  const saved = (await download(page)).documents[0].pages[0];
  const ports = networkDevice(saved.nodes[1])!.ports;
  expect(ports).toHaveLength(256);
  expect(ports.at(-1)?.name).toBe('SFP+ 01');
  expect(networkCable(saved.connections[0])?.targetPort).toBe(ports[254].id);
});

test('keep the active port editable when its name stops matching the search', async ({
  page,
}) => {
  const {
    start,
    first,
    insert,
    count,
    filter,
    rows,
    name,
    button,
    apply,
    dialog,
  } = await equipment(page);
  await start.press('Enter');
  await first.fill('Étage 01');
  await count.fill('5');
  await insert.press('Enter');
  await start.press('Enter');
  await first.fill('E\u0301tage 01');
  await expect(insert).toBeDisabled();
  await page.keyboard.press('Escape');
  await filter.fill('E\u0301TAGE 05');
  await expect(rows).toHaveCount(1);
  await rows.first().press('Enter');
  await name.fill('');
  await expect(name).toBeFocused();
  await expect(apply).toBeDisabled();
  await name.fill('E\u0301tage 01');
  await expect(apply).toBeDisabled();
  await name.fill('');
  await name.pressSequentially('Uplink');
  await expect(name).toHaveValue('Uplink');
  await expect(apply).toBeEnabled();
  await button('Remove').press('Enter');
  await expect(filter).toHaveCount(0);
  await expect(name).toHaveCount(4);
  await expect(name.last()).toHaveValue('Étage 04');
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(
    networkDevice((await download(page)).documents[0].pages[0].nodes[1])?.ports,
  ).toHaveLength(4);
});
