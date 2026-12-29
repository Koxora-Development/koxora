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
  buildScene,
  pageCode,
  exportPageCode,
  readConnection,
} from '../../packages/editor-core/src/index';

async function example(page: Page) {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  await page.context().setOffline(true);
  await page.reload();
  const dialog = await open(page);
  await load(page, readFileSync('docs/examples/network-obstacles.drawio'));
  await dialog
    .getByRole('radio', { name: 'Isometric where available' })
    .press('Space');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Fit content', exact: true }).click();
  return (await download(page)).documents[0].pages[0];
}

async function preview(page: Page) {
  await activateOfficeMenu(page, 'Format', 'Arrange network');
  const dialog = page.getByRole('dialog', { name: 'Arrange network' });
  await dialog
    .getByRole('checkbox', { name: 'Route cables only' })
    .press('Space');
  return dialog;
}

test('route around imported equipment and its captions offline, cancel, apply, export and undo in one step', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const original = await example(page);
  const dialog = await preview(page);
  await expect(dialog.locator('.network-result')).toContainText(
    'Rerouted cables · 2',
  );
  await expect(dialog.locator('dd')).toHaveText([
    '2 → 0',
    '0 → 0',
    '2 → 0',
    /px/,
  ]);
  const paths = dialog.locator('.scene-connection');
  const proposed = await paths.evaluateAll((lines) =>
    lines.map((l) => l.getAttribute('d')),
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect((await download(page)).documents[0].pages[0].connections).toEqual(
    original.connections,
  );
  await preview(page);
  const apply = dialog.getByRole('button', { name: 'Apply changes' });
  await apply.press('Enter');
  await expect(dialog).toHaveCount(0);
  const saved = (await download(page)).documents[0].pages[0];
  expect(saved.nodes).toEqual(original.nodes);
  const code = pageCode(saved);
  // Portable JSON rebuilds the isometric devices in a separate project.
  expect(
    new TextDecoder().decode(
      exportPageCode(code, () => crypto.randomUUID(), new Date().toISOString()),
    ),
  ).toBe(code.text);
  expect(buildScene(saved).connections.map((c) => c.path)).toEqual(proposed);
  for (const [index, c] of saved.connections.entries()) {
    const old = original.connections[index];
    expect(c.waypoints).toHaveLength(4);
    expect([c.id, c.sourceId, c.targetId]).toEqual([
      old.id,
      old.sourceId,
      old.targetId,
    ]);
    expect(readConnection(c)).toEqual({
      ...readConnection(old),
      routing: 'orthogonal',
    });
  }
  await preview(page);
  await expect(dialog.locator('.network-result')).toContainText(
    'Rerouted cables · 0',
  );
  await expect(apply).toBeDisabled();
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, 'File', 'Export', 'Page image…');
  const [svg] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export image', exact: true }).click(),
  ]);
  const xml = readFileSync((await svg.path())!, 'utf8');
  expect(xml).toContain('10 Gbit/s');
  expect(xml).toContain('Wi-Fi 6');
  for (const path of proposed) expect(xml).toContain(path);
  await activateOfficeMenu(page, 'File', 'Print…');
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save as PDF', exact: true }).click(),
  ]);
  expect(readFileSync((await pdf.path())!).toString('latin1', 0, 5)).toBe(
    '%PDF-',
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await download(page)).documents[0].pages[0].connections).toEqual(
    original.connections,
  );
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  expect((await download(page)).documents[0].pages[0].connections).toEqual(
    saved.connections,
  );
});

test('reroute only one cable and adjust its fourth bend with the keyboard', async ({
  page,
}) => {
  const original = await example(page);
  const picker = page.getByRole('combobox', {
    name: 'Diagram element',
    exact: true,
  });
  async function select() {
    if (!(await picker.isVisible()))
      await page.getByRole('button', { name: 'Objects', exact: true }).click();
    await picker.selectOption(original.connections[0].id);
  }
  await select();
  const dialog = await preview(page);
  await expect(dialog.locator('.network-result')).toContainText(
    'Rerouted cables · 1',
  );
  await expect(dialog.locator('dd').nth(2)).toHaveText('2 → 1');
  await dialog.getByRole('button', { name: 'Apply changes' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await select();
  await expect(page.locator('[data-connection-grip-id]')).toHaveCount(4);
  const grip = page.getByRole('spinbutton', { name: 'Control point 4 · X' });
  await grip.fill('745');
  await grip.press('Tab');
  const [first, second] = (await download(page)).documents[0].pages[0]
    .connections;
  expect(first.waypoints[3].x).toBe(745);
  expect(second).toEqual(original.connections[1]);
  await page.getByRole('button', { name: 'Reset path' }).click();
  await expect(page.locator('[data-connection-grip-id]')).toHaveCount(2);
  expect(
    (await download(page)).documents[0].pages[0].connections[0].waypoints,
  ).toEqual([]);
});

test('keep the routing result and zoom controls readable at 200% in a narrow pane', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await example(page);
  await page.setViewportSize({ width: 390, height: 860 });
  const dialog = await preview(page);
  const controls = dialog.locator('.source-preview-tools');
  await controls.scrollIntoViewIfNeeded();
  for (const area of [
    dialog,
    controls,
    controls.locator('div'),
    dialog.locator('.network-score'),
  ])
    expect(
      await area.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  for (const text of [
    dialog.locator('.network-result strong'),
    dialog.locator('dd').first(),
  ])
    expect(
      await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(24);
  const plus = dialog.getByRole('button', { name: 'Zoom in', exact: true });
  await expect(plus).toBeInViewport({ ratio: 0.95 });
  await plus.press('Enter');
  await expect(
    dialog.getByRole('button', { name: 'Zoom out', exact: true }),
  ).toBeEnabled();
  await dialog
    .getByRole('button', { name: 'Fit content', exact: true })
    .press('Enter');
  await dialog.getByRole('button', { name: 'Apply changes' }).press('Enter');
  await expect(dialog).toHaveCount(0);
});
