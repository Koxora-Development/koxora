import { readFileSync } from 'node:fs';
import { expect, test } from './download-test';
import {
  confirm,
  download,
  load,
  open,
  packed,
  waitForOffline,
} from './drawio-helpers';
import { activateOfficeMenu } from './office-menu-path';
import {
  elementLink,
  readConnection,
  readRichText,
  resolveAppearance,
} from '../../packages/editor-core/src/index';
import {
  NETWORK_FEATURE,
  networkDevice,
  networkCable,
} from '../../packages/project/src/index';

const sample = readFileSync('docs/examples/network-devices.drawio', 'utf8');

test('outline external captions only while reviewing a drawing on a dark canvas', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', theme: 'dark' }),
    );
  });
  await page.goto('/');
  const dialog = await open(page);
  await load(page, sample.replace('html=1;', 'html=1;fontColor=#ffffff;'));
  const above = '[data-external-label="above"] text';
  const below = '[data-external-label="below"]';
  const rich = dialog.locator(below + ' span').filter({ hasText: 'Backup' });
  await expect(rich).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(rich).toHaveCSS('text-shadow', /rgb\(0, 0, 0\)/);
  await dialog.getByRole('combobox').selectOption('1');
  const label = dialog.locator(above);
  await expect(label).toHaveText('Floor 1');
  await expect(label).toHaveCSS('fill', 'rgb(0, 0, 0)');
  await expect(label).toHaveCSS('stroke', 'rgb(255, 255, 255)');
  await expect(label).toHaveCSS('paint-order', /^stroke/);
  await expect(
    dialog.locator('text.scene-label').filter({ hasText: 'Lab' }),
  ).toHaveCSS('stroke', 'none');
  // The editor only paints objects within the viewport. Include the far right server.
  await page.setViewportSize({ width: 1440, height: 960 });
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const canvas = page.locator('.interactive-canvas');
  await expect(
    canvas.locator(below + ' span').filter({ hasText: 'Backup' }),
  ).toHaveCSS('text-shadow', 'none');
  await expect(canvas.locator(below + ' text').first()).toHaveCSS(
    'stroke',
    'none',
  );
  const project = await download(page);
  const [campus, office] = project.documents[0].pages;
  expect(resolveAppearance(campus.nodes[3]).textColor.toLowerCase()).toBe(
    '#ffffff',
  );
  expect(resolveAppearance(office.nodes[0]).textColor).toBe('#000000');
});

test('switch between native device symbols offline, wire the projected switch and reopen both pages', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  await context.setOffline(true);
  const dialog = await open(page);
  const first = sample.match(/<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/)![0];
  await load(page, sample.replace(first, packed(first)));
  const studio = dialog.getByRole('radio', { name: 'Studio symbols' });
  const iso = dialog.getByRole('radio', { name: 'Isometric where available' });
  const rows = dialog.locator('.drawio-changes li');
  const pages = dialog.getByRole('combobox');
  const count = dialog
    .locator('.drawio-count')
    .filter({ hasText: 'Recognized devices' })
    .locator('b');
  await expect(studio).toBeChecked();
  await expect(count).toHaveText('4');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText('Network switch');
  await expect(dialog.locator('[data-external-label="below"]')).toHaveCount(4);
  await pages.selectOption('1');
  await expect(count).toHaveText('2');
  await studio.press('ArrowRight');
  await expect(iso).toBeChecked();
  await expect(pages).toHaveValue('1');
  await expect(iso).toBeFocused();
  await expect(rows.first()).toContainText('Isometric network switch');
  await expect(rows.nth(1)).toContainText('IP phone');
  await expect(dialog.locator('[data-external-label="above"]')).toHaveCount(1);
  await pages.selectOption('0');
  await dialog.getByRole('searchbox').fill('ISOMETRIC NETWORK SWITCH');
  await expect(rows).toHaveCount(1);
  await rows
    .getByRole('button', { name: /Distribution · Isometric network switch/ })
    .press('Enter');
  await expect(dialog.locator('rect.source-highlight')).toHaveCount(1);
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const project = await download(page);
  expect(project.manifest.requiredFeatures).not.toContain(NETWORK_FEATURE);
  expect(project.assets).toHaveLength(0);
  const [campus, office] = project.documents[0].pages;
  expect(campus.nodes.map((n) => n.kind)).toEqual([
    'isometric-router',
    'isometric-switch',
    'isometric-access-point',
    'isometric-server',
  ]);
  expect(office.nodes.map((n) => n.kind)).toEqual([
    'isometric-switch',
    'ip-phone',
    'rectangle',
  ]);
  expect(office.nodes[0].id).not.toBe(campus.nodes[1].id);
  expect(resolveAppearance(office.nodes[0]).labelPosition).toBe('above');
  const core = campus.nodes[1];
  expect(core.geometry).toMatchObject({
    x: 413,
    y: 183,
    width: 180,
    height: 110,
  });
  expect(resolveAppearance(core)).toMatchObject({
    fill: '#d9e3ff',
    stroke: '#27448d',
    labelPosition: 'below',
  });
  expect(elementLink(project, core.id)).toMatchObject({
    target: { pageId: office.id },
  });
  expect(
    readRichText(campus.nodes[3])?.paragraphs[0].runs[0].style.fontWeight,
  ).toBe(700);
  expect(campus.connections.map((c) => [c.sourceId, c.targetId])).toEqual([
    [campus.nodes[0].id, core.id],
    [core.id, campus.nodes[2].id],
    [core.id, campus.nodes[3].id],
  ]);
  for (const connection of campus.connections) {
    expect(readConnection(connection)).toMatchObject({
      sourceAnchor: { x: 1, y: 0.5 },
      targetAnchor: { x: 0, y: 0.5 },
    });
    expect(networkCable(connection)).toBeUndefined();
  }
  await activateOfficeMenu(page, 'Format', 'Network properties');
  const network = page.getByRole('dialog', { name: 'Network properties' });
  const item = network.getByRole('combobox', {
    name: 'Device or cable',
    exact: true,
  });
  await expect(item.locator('optgroup').first().locator('option')).toHaveCount(
    4,
  );
  await item.selectOption({ index: 1 });
  const wires = network.locator('.network-wire');
  await expect(wires).toHaveCount(3);
  await network
    .getByRole('button', { name: 'Add port', exact: true })
    .press('Enter');
  await network.getByRole('textbox', { name: 'Port name' }).fill('SFP+ 1');
  await wires.first().locator('select').selectOption({ label: 'SFP+ 1' });
  await network.getByRole('button', { name: 'Apply changes' }).press('Enter');
  await expect(network).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  const [next, second] = (await download(page)).documents[0].pages;
  const port = networkDevice(next.nodes[1])!.ports[0];
  expect(port.name).toBe('SFP+ 1');
  expect(networkCable(next.connections[0])).toEqual({
    version: 1,
    targetPort: port.id,
  });
  expect(next.connections.slice(1)).toEqual(campus.connections.slice(1));
  expect(second).toEqual(office);
});

test('review rectangles at 200%, cancel and append all pages with one undo step', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = await open(page);
  await load(page, sample);
  const group = dialog.getByRole('radiogroup', {
    name: 'Network symbols on all pages',
  });
  const rect = group.getByRole('radio', { name: 'Rectangles' });
  await rect.press('Space');
  await expect(dialog.locator('.drawio-changes li').first()).toContainText(
    'Rectangle',
  );
  expect(
    await group.evaluate((el) =>
      [el, ...el.querySelectorAll('label')].every(
        (item) => item.scrollWidth <= item.clientWidth + 1,
      ),
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(tabs).toHaveCount(1);
  await open(page);
  await load(page, sample);
  await expect(
    group.getByRole('radio', { name: 'Studio symbols' }),
  ).toBeChecked();
  await rect.press('Space');
  const append = dialog.getByRole('button', { name: /Append all pages to / });
  await expect(append).toBeEnabled();
  await append.press('Enter');
  await expect(tabs).toHaveCount(3);
  await page.setViewportSize({ width: 1440, height: 960 });
  const [, campus, office] = (await download(page)).documents[0].pages;
  expect(
    [...campus.nodes, ...office.nodes].every((n) => n.kind === 'rectangle'),
  ).toBe(true);
  expect(campus.connections).toHaveLength(3);
  expect(resolveAppearance(office.nodes[0]).labelPosition).toBe('above');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tabs).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(tabs).toHaveCount(3);
});

test('a late symbol preview cannot replace a newer choice or another file', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  await load(page, sample);
  const iso = dialog.getByRole('radio', { name: 'Isometric where available' });
  const rect = dialog.getByRole('radio', { name: 'Rectangles' });
  const rows = dialog.locator('.drawio-changes li');
  await expect(rows).toHaveCount(4);
  // Hold exactly the next read. Neither the old nor the pending preview
  // can be confirmed while routes are being rebuilt.
  const hold = () =>
    page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        File.prototype.arrayBuffer = read;
        const bytes = await read.call(this);
        await new Promise<void>((resolve) => {
          window.addEventListener('releaseRead', () => resolve(), {
            once: true,
          });
          document.documentElement.dataset.held = 'yes';
        });
        delete document.documentElement.dataset.held;
        return bytes;
      };
    });
  const release = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('releaseRead')));
    await expect(page.locator('html')).not.toHaveAttribute('data-held', 'yes');
  };
  for (const replaceFile of [false, true]) {
    await hold();
    await iso.press('Space');
    await expect(page.locator('html')).toHaveAttribute('data-held', 'yes');
    await expect(confirm(page)).toBeDisabled();
    await expect(dialog.locator('.drawio-review')).toHaveCount(0);
    if (replaceFile)
      await load(
        page,
        readFileSync('docs/examples/conversion-review.drawio'),
        'Other.drawio',
      );
    else await rect.press('Space');
    await expect(confirm(page)).toBeEnabled();
    await release();
    if (!replaceFile) {
      await expect(rect).toBeChecked();
      await expect(rows.first()).toContainText('Rectangle');
    }
  }
  await expect(dialog.getByRole('radiogroup')).toHaveCount(0);
  await expect(rows.first()).toContainText('Köln Office');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const value = await download(page);
  expect(value.manifest.title).toBe('Other');
  expect(value.documents[0].pages[1].title).toBe('Annex');
});

test('only an exact device vertex may opt in, never a caption, connector or URL', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await waitForOffline(page);
  const dialog = await open(page);
  const requests: string[] = [];
  context.on('request', (req) => {
    if (req.url().includes('example.invalid')) requests.push(req.url());
  });
  await context.setOffline(true);
  const model =
    '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
    '<mxCell id="a" parent="1" vertex="1" value="Router" style="shape=mxgraph.cisco19.rect;prIcon=https://example.invalid/router;verticalLabelPosition=top;verticalAlign=bottom"><mxGeometry x="40" y="130" width="100" height="76" as="geometry"/></mxCell>' +
    '<mxCell id="b" parent="1" vertex="1" value="mxgraph.networks.router" style="shape=mxgraph.networks2.icon;network2Icon=mxgraph.networks2.router.custom"><mxGeometry x="450" y="130" width="158" height="76" as="geometry"/></mxCell>' +
    '<mxCell id="c" parent="1" edge="1" source="a" target="b" value="Server" style="shape=mxgraph.networks.router;endArrow=none"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel>';
  await load(page, model);
  await expect(confirm(page)).toBeEnabled();
  await expect(dialog.getByRole('radiogroup')).toHaveCount(0);
  await expect(dialog).not.toContainText('example.invalid');
  await expect(dialog.locator('[data-external-label="above"]')).toHaveCount(1);
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const project = await download(page);
  const drawing = project.documents[0].pages[0];
  expect(drawing.nodes.map((n) => n.kind)).toEqual(['rectangle', 'rectangle']);
  expect(drawing.connections).toHaveLength(1);
  expect(readConnection(drawing.connections[0]).label).toBe('Server');
  expect(JSON.stringify(project)).not.toContain('example.invalid');
  expect(requests).toEqual([]);
});
