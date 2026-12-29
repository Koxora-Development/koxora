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
  NETWORK_KEY,
  networkCable,
  networkDevice,
} from '../../packages/project/src/index';
import {
  elementLink,
  readConnection,
} from '../../packages/editor-core/src/index';

const graphics = readFileSync('docs/examples/embedded-graphics.drawio', 'utf8');

async function importDrawing(page: Page, source: string) {
  const preview = await open(page);
  await load(page, source, 'Equipment.drawio');
  await confirm(page).click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}

function properties(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Network properties' });
  const item = dialog.getByRole('combobox', {
    name: 'Device or cable',
    exact: true,
  });
  const apply = dialog.getByRole('button', { name: 'Apply changes' });
  const open = () => activateOfficeMenu(page, 'Format', 'Network properties');
  const add = async (name: string) => {
    await dialog
      .getByRole('button', { name: 'Add port', exact: true })
      .press('Enter');
    await dialog.getByRole('textbox', { name: 'Port name' }).last().fill(name);
  };
  const rows = dialog
    .getByRole('region', { name: 'Connected cables' })
    .locator('.network-wire');
  return { dialog, item, apply, open, add, rows };
}

test('wire a draw.io image in both directions, keep the far port and undo the whole assignment offline', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  await context.setOffline(true);
  await importDrawing(page, graphics);
  const original = await download(page);
  const [office, rack] = original.documents[0].pages;
  expect(original.manifest.requiredFeatures).not.toContain(NETWORK_FEATURE);
  await page.getByRole('button', { name: 'Fit content' }).click();
  const canvas = page.locator('.interactive-canvas');
  const device = canvas.locator('[data-node-id="' + office.nodes[1].id + '"]');
  await device.click();
  const { dialog, item, apply, open, add, rows } = properties(page);
  await open();
  await expect(item.locator('option:checked')).toContainText('Switch 01');
  await expect(item.locator('optgroup')).toHaveCount(2);
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('select')).toBeDisabled();
  await expect(apply).toBeDisabled();
  await add('Left');
  await add('Right');
  const incoming = dialog.getByRole('combobox', {
    name: /Target port .*LAN 1/,
  });
  const outgoing = dialog.getByRole('combobox', {
    name: /Source port .*LAN 2/,
  });
  await incoming.selectOption({ label: 'Left' });
  await outgoing.selectOption({ label: 'Left' });
  await expect(
    dialog.getByText('Multiple cable ends use this physical port'),
  ).toBeVisible();
  await dialog
    .locator('.network-warnings')
    .getByRole('button', { name: /LAN 2/ })
    .press('Enter');
  await expect(item).toBeFocused();
  await expect(item.locator('option:checked')).toContainText('LAN 2');
  await dialog
    .locator('.network-endpoint')
    .first()
    .getByRole('button')
    .press('Enter');
  await expect(item.locator('option:checked')).toContainText('Switch 01');
  await outgoing.selectOption({ label: 'Right' });
  await expect(dialog.locator('.network-warnings')).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'Remove' }).first(),
  ).toBeDisabled();
  await rows.first().getByRole('button').press('Enter');
  await expect(item).toBeFocused();
  await expect(item.locator('option:checked')).toContainText('LAN 1');
  const target = dialog.getByRole('combobox', {
    name: 'Target port',
    exact: true,
  });
  await expect(target.locator('option:checked')).toHaveText('Left');
  await dialog.getByLabel('Medium').selectOption('copper');
  await dialog.getByLabel('Speed (Mbit/s)').fill('1000');
  await dialog.getByRole('button', { name: /Desk A/ }).press('Enter');
  await expect(item).toBeFocused();
  await add('Ethernet');
  await rows.first().locator('select').selectOption({ label: 'Ethernet' });
  await rows.first().getByRole('button').click();
  await dialog.getByRole('button', { name: /Switch 01/ }).press('Enter');
  await expect(incoming.locator('option:checked')).toHaveText('Left');
  await incoming.selectOption('');
  await expect(
    dialog.getByRole('button', { name: 'Remove' }).first(),
  ).toBeEnabled();
  await incoming.selectOption({ label: 'Right' });
  await outgoing.selectOption({ label: 'Left' });
  await dialog.getByRole('textbox', { name: 'Port name' }).last().fill('North');
  await expect(incoming.locator('option:checked')).toHaveText('North');
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const saved = await download(page);
  const [next, second] = saved.documents[0].pages;
  expect(saved.manifest.requiredFeatures).toContain(NETWORK_FEATURE);
  expect(saved.assets).toEqual(original.assets);
  expect(saved.files).toEqual(original.files);
  expect(second).toEqual(rack);
  expect(next.nodes.map((n) => n.geometry)).toEqual(
    office.nodes.map((n) => n.geometry),
  );
  expect(next.nodes[2]).toEqual(office.nodes[2]);
  expect(elementLink(saved, next.nodes[1].id)).toMatchObject({
    target: { pageId: rack.id },
  });
  const [left, north] = networkDevice(next.nodes[1])!.ports;
  expect(north.name).toBe('North');
  expect(networkCable(next.connections[0])).toEqual({
    version: 1,
    sourcePort: networkDevice(next.nodes[0])!.ports[0].id,
    targetPort: north.id,
    medium: 'copper',
    speed: 1000,
  });
  expect(networkCable(next.connections[1])).toEqual({
    version: 1,
    sourcePort: left.id,
  });
  for (const [i, edge] of next.connections.entries()) {
    const before = office.connections[i];
    expect(readConnection(edge)).toEqual(readConnection(before));
    expect({
      ...edge,
      extensions: { ...edge.extensions, [NETWORK_KEY]: undefined },
    }).toEqual(before);
  }
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await download(page);
  expect(undone.manifest.requiredFeatures).toEqual(
    original.manifest.requiredFeatures,
  );
  expect(undone.documents[0].pages[0].connections).toEqual(office.connections);
  expect(undone.documents[0].pages[0].nodes).toEqual(office.nodes);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(device.locator('svg')).toHaveCount(1);
  await device.click();
  await open();
  await expect(incoming.locator('option:checked')).toHaveText('North');
  await expect(outgoing.locator('option:checked')).toHaveText('Left');
  await expect(item.locator('optgroup').first()).toHaveAttribute(
    'label',
    'Devices',
  );
});

test('switching items preserves incomplete values and clearing or cancelling assignments leaves no profiles', async ({
  page,
}) => {
  await page.goto('/');
  await importDrawing(page, graphics);
  const { dialog, item, apply, open, add, rows } = properties(page);
  await open();
  await item.selectOption({ index: 1 });
  await add('Backbone');
  await rows.first().locator('select').selectOption({ label: 'Backbone' });
  await rows.first().getByRole('button').press('Enter');
  await dialog.getByLabel('Speed (Mbit/s)').fill('1e');
  await dialog.getByRole('button', { name: /Switch 01/ }).press('Enter');
  await expect(apply).toBeDisabled();
  await rows.first().getByRole('button').press('Enter');
  await expect(dialog.getByLabel('Speed (Mbit/s)')).toHaveValue('1e');
  await dialog.getByLabel('Speed (Mbit/s)').fill('');
  await dialog.getByRole('button', { name: /Switch 01/ }).press('Enter');
  await rows.first().locator('select').selectOption('');
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(apply).toBeDisabled();
  await add('Temporary');
  await rows.last().locator('select').selectOption({ label: 'Temporary' });
  await expect(apply).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const saved = await download(page);
  expect(saved.manifest.requiredFeatures).not.toContain(NETWORK_FEATURE);
  expect(
    saved.documents[0].pages[0].nodes.every((n) => !networkDevice(n)),
  ).toBe(true);
  expect(
    saved.documents[0].pages[0].connections.every((e) => !networkCable(e)),
  ).toBe(true);
});

test('imported loops can share a socket but cannot be rewired into identical paths', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await waitForOffline(page);
  await context.setOffline(true);
  await importDrawing(
    page,
    '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
      '<mxCell id="d" parent="1" vertex="1" value="Switch"><mxGeometry x="120" y="130" width="100" height="70" as="geometry"/></mxCell>' +
      '<mxCell id="a" edge="1" parent="1" source="d" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>' +
      '<mxCell id="b" edge="1" parent="1" source="d" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>' +
      '</root></mxGraphModel>',
  );
  const { dialog, item, apply, open, add, rows } = properties(page);
  const assign = (i: number, label: string) =>
    rows.nth(i).locator('select').selectOption({ label });
  await open();
  await expect(rows).toHaveCount(4);
  for (const name of ['A', 'B', 'C']) await add(name);
  await assign(0, 'A');
  await assign(1, 'A');
  await expect(dialog.locator('.network-port-footer span').first()).toHaveText(
    '#1',
  );
  await expect(
    dialog.getByText('Multiple cable ends use this physical port'),
  ).toBeVisible();
  await expect(apply).toBeEnabled();
  await assign(1, 'B');
  await assign(2, 'A');
  await assign(3, 'C');
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await open();
  await item.selectOption({ index: 0 });
  await assign(3, 'B');
  await expect(dialog.getByRole('alert')).toContainText(
    'This connection already exists',
  );
  await expect(apply).toBeDisabled();
  await assign(3, 'C');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(apply).toBeDisabled();
  await assign(2, 'B');
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const saved = (await download(page)).documents[0].pages[0];
  const [a, b, c] = networkDevice(saved.nodes[0])!.ports;
  expect(saved.connections.map((edge) => networkCable(edge))).toEqual([
    { version: 1, sourcePort: a.id, targetPort: b.id },
    { version: 1, sourcePort: b.id, targetPort: c.id },
  ]);
});

test('at 200% in a narrow dialog, page through cables without changing hidden endpoints or losing selections', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 860 });
  await page.goto('/');
  const nodes = Array.from(
    { length: 9 },
    (_, i) =>
      '<mxCell id="d' +
      i +
      '" vertex="1" parent="1" value="Device ' +
      i +
      '" ' +
      (i === 8 ? 'visible="0"' : '') +
      '><mxGeometry x="' +
      i * 100 +
      '" y="50" width="70" height="40" as="geometry"/></mxCell>',
  );
  const wires = nodes
    .slice(1)
    .map(
      (_, i) =>
        '<mxCell id="e' +
        i +
        '" parent="1" edge="1" source="d0" target="d' +
        (i + 1) +
        '" value="Link ' +
        (i + 1) +
        '"><mxGeometry relative="1" as="geometry"/></mxCell>',
    );
  await importDrawing(
    page,
    '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
      nodes.join('') +
      wires.join('') +
      '</root></mxGraphModel>',
  );
  const { dialog, item, apply, open, add, rows } = properties(page);
  await open();
  await expect(item.locator('option')).toHaveCount(15);
  await add('Ethernet 1');
  await add('Ethernet 2');
  await expect(rows).toHaveCount(6);
  await rows.first().locator('select').selectOption({ label: 'Ethernet 1' });
  await dialog.getByRole('button', { name: 'Next connections' }).press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Link 7');
  await rows.first().locator('select').selectOption({ label: 'Ethernet 2' });
  await dialog
    .getByRole('button', { name: 'Previous connections' })
    .press('Enter');
  await expect(rows.first().locator('option:checked')).toHaveText('Ethernet 1');
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  for (const control of [
    rows.first().locator('button'),
    rows.first().locator('select'),
    dialog.getByLabel('Port name').first(),
    dialog.getByLabel('Speed (Mbit/s)').first(),
  ])
    expect(
      await control.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(23);
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const saved = (await download(page)).documents[0].pages[0];
  const ports = networkDevice(saved.nodes[0])!.ports;
  expect(networkCable(saved.connections[0])?.sourcePort).toBe(ports[0].id);
  expect(networkCable(saved.connections[6])?.sourcePort).toBe(ports[1].id);
  expect(networkCable(saved.connections[7])).toBeUndefined();
});
