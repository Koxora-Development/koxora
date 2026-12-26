import { applyEdit } from '../../packages/editor-core/src/index';
import { test, expect, type Page } from '@playwright/test';
import { exportProject } from '../../packages/project/src/index';
import { largeDrawing } from '../fixtures/large-drawing';
async function open(page: Page, project = largeDrawing()) {
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora')
    .setInputFiles({
      name: 'College.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.context().setOffline(true);
  await page
    .getByRole('button', { name: 'Objects', exact: true })
    .press('Enter');
  return project.documents[0].pages[0];
}

test('reveal by layer, navigate the minimap and preserve an incomplete JSON edit offline', async ({
  page,
}, info) => {
  const drawing = await open(page);
  const target = drawing.nodes[399];
  const canvas = page.locator('.interactive-canvas');
  const search = page.getByRole('searchbox', { name: 'Search objects' });
  const list = page.getByLabel('Diagram element', { exact: true });
  const filter = page.getByLabel('All visible layers');
  await expect(list.locator('option')).toHaveCount(400);
  await expect(list.locator('option').nth(1)).toHaveAttribute('disabled', '');
  await expect(
    list.locator('option[value="' + drawing.nodes[1].id + '"]'),
  ).toHaveCount(0);
  await search.fill('Room 1 Protected');
  await search.press('Enter');
  await expect(canvas).toHaveAttribute('data-selection', '[]');
  await filter.selectOption({ label: 'Upper floor' });
  await search.fill('ROOM 400');
  await expect(list.locator('option')).toHaveCount(2);
  await search.press('Enter');
  await expect(canvas).toHaveAttribute(
    'data-selection',
    JSON.stringify([target.id]),
  );
  await expect(search).toBeFocused();
  await expect(
    page.locator('[data-node-id="' + target.id + '"]'),
  ).toBeVisible();
  const camera = () => canvas.getAttribute('data-camera');
  const size = await canvas.boundingBox();
  const toggle = page.getByRole('button', { name: 'Minimap', exact: true });
  await toggle.press('Enter');
  const map = page.locator('.drawing-minimap');
  await expect(map.locator('rect')).toHaveAttribute('width', /\d/);
  const start = await camera();
  await map.press('ArrowLeft');
  await expect.poll(camera).not.toBe(start);
  await expect(map).toBeFocused();
  await map.press('Shift+F10');
  await expect(page.locator('.context-menu')).toHaveCount(0);
  await map.click({ position: { x: 10, y: 10 } });
  await expect
    .poll(async () => JSON.parse((await camera())!).x)
    .toBeLessThan(800);
  await page.getByRole('button', { name: 'Fit selection' }).press('Enter');
  await expect(
    page.locator('[data-node-id="' + target.id + '"]'),
  ).toBeVisible();
  await expect(canvas).toHaveAttribute(
    'data-selection',
    JSON.stringify([target.id]),
  );
  await expect(canvas).toHaveCSS('height', size!.height + 'px');
  await page.getByRole('button', { name: 'Show in JSON' }).press('Enter');
  const field = page.getByRole('textbox', { name: 'Page code' });
  const text = await field.inputValue();
  const alias = JSON.parse(text).shapes[399].id;
  await expect(page.locator('.source-mirror .source-active')).toContainText(
    '"' + alias + '"',
  );
  await field.press('ControlOrMeta+Home');
  await field.evaluate((input) => input.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Show in JSON' }).press('Enter');
  await expect(page.locator('.source-mirror .source-active')).toContainText(
    '"' + alias + '"',
  );
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('college.png') });
  await map.press('Escape');
  await expect(map).toHaveCount(0);
  await expect(canvas).toBeFocused();
  await field.press('ControlOrMeta+End');
  await field.evaluate((input: HTMLTextAreaElement) =>
    input.setSelectionRange(input.value.length, input.value.length),
  );
  await page.keyboard.insertText('{');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveValue(text + '{');
  await expect(field).toBeFocused();
  await expect(page.locator('.canvas-stage')).toHaveAttribute('inert', '');
  await expect(canvas).toHaveAttribute(
    'data-selection',
    JSON.stringify([target.id]),
  );
  await field.press('Backspace');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
});

test('opening the inspector reveals a result displaced by the narrower canvas', async ({
  page,
}) => {
  const drawing = await open(page, largeDrawing(40));
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  const id = drawing.nodes[2].id;
  await page.getByLabel('Diagram element', { exact: true }).selectOption(id);
  await expect(page.locator('.office-properties')).toBeVisible();
  await expect(page.locator('[data-node-id="' + id + '"]')).toBeVisible();
  await expect
    .poll(
      async () =>
        JSON.parse(
          (await page
            .locator('.interactive-canvas')
            .getAttribute('data-camera'))!,
        ).x,
    )
    .toBeGreaterThan(400);
});
test('drag guides disappear on cancel and one size edit preserves other properties and undoes together', async ({
  page,
}, info) => {
  const fixture = largeDrawing(8),
    nodes = fixture.documents[0].pages[0].nodes;
  Object.assign(nodes[2].geometry, { x: -245, y: -80, width: 100 });
  Object.assign(nodes[3].geometry, { x: 85, y: -80, width: 130 });
  await open(page, fixture);
  const a = page.locator('[data-node-id="' + nodes[2].id + '"]'),
    b = page.locator('[data-node-id="' + nodes[3].id + '"]');
  const box = (await a.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 32, y, { steps: 4 });
  await expect(page.locator('.alignment-guide').first()).toHaveAttribute(
    'y1',
    '-81',
  );
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('guides.png') });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.alignment-guide')).toHaveCount(0);
  await a.click({ modifiers: ['Alt'] });
  await b.click({ modifiers: ['Alt', 'Shift'] });
  await a.click({ button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: 'Element properties', exact: true })
    .click();
  const panel = page.getByRole('region', {
    name: 'Format selection',
    exact: true,
  });
  const width = panel.getByLabel('Width', { exact: true });
  await expect(width).toHaveAttribute('placeholder', 'Mixed');
  await expect(width).toHaveValue('');
  await expect(panel.getByLabel('Height', { exact: true })).toHaveValue('80');
  await width.fill('168');
  await width.press('Tab');
  await expect(width).toHaveValue('168');
  const get = async () => {
    await page.getByRole('tab', { name: 'Editor', exact: true }).click();
    return JSON.parse(
      await page.getByLabel('Page code', { exact: true }).inputValue(),
    ).shapes;
  };
  const changed = await get();
  expect(changed[2]).toMatchObject({ width: 168, height: 80, x: -245, y: -80 });
  expect(changed[3]).toMatchObject({ width: 168, height: 80, x: 85, y: -80 });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const before = await get();
  expect(before[2].width).toBe(100);
  expect(before[3].width).toBe(130);
  changed[2].width = 100;
  changed[3].width = 130;
  expect(changed).toEqual(before);
});

test('a map with letterboxing keeps pointer navigation on the page and cannot cover a revealed result', async ({
  page,
}) => {
  const project = largeDrawing(40);
  const target = project.documents[0].pages[0].nodes[21];
  Object.assign(target.geometry, { x: 245, y: 186 });
  await open(page, project);
  await page.getByRole('button', { name: 'Minimap', exact: true }).click();
  const map = page.locator('.drawing-minimap');
  const search = page.getByRole('searchbox', { name: 'Search objects' });
  await search.fill('Room 22');
  await search.press('Enter');
  const selected = page.locator('[data-node-id="' + target.id + '"]');
  await expect
    .poll(async () => {
      const rect = await selected.boundingBox();
      return rect && rect.y + rect.height;
    })
    .toBeLessThan((await map.boundingBox())!.y);
  await map.click({ position: { x: 70, y: 12 } });
  const camera = async () =>
    JSON.parse(
      (await page.locator('.interactive-canvas').getAttribute('data-camera'))!,
    );
  await expect.poll(async () => (await camera()).x).toBeGreaterThan(500);
  expect((await camera()).y).toBeGreaterThan(-50);
});

test('search can reveal a shape beyond the 1500 element paint limit without increasing the budget', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const fixture = largeDrawing(1520);
  const nodes = fixture.documents[0].pages[0].nodes;
  nodes.forEach((node, i) => {
    node.kind = 'rectangle';
    node.content.text = i === nodes.length - 1 ? 'Wanted' : '';
    Object.assign(node.geometry, {
      x: (i % 40) * 15 - 295,
      y: Math.floor(i / 40) * 12 - 228,
      width: 12,
      height: 10,
    });
  });
  await open(page, fixture);
  const search = page.getByRole('searchbox', { name: 'Search objects' });
  await search.fill('Wanted');
  await search.press('Enter');
  const canvas = page.locator('.interactive-canvas');
  await expect(
    canvas.locator('[data-node-id="' + nodes.at(-1)!.id + '"]'),
  ).toBeVisible();
  await expect(canvas.locator('.selection-outline').first()).toBeVisible();
  await expect(canvas.locator('[data-node-id]')).toHaveCount(1500);
});
test('a drawn line cannot be displaced by editing a shared shape height', async ({
  page,
}) => {
  const project = largeDrawing(8),
    d = project.documents[0],
    p = d.pages[0];
  const id = crypto.randomUUID();
  Object.assign(p.nodes[2].geometry, { x: -245, y: -80 });
  const fixture = applyEdit(
    project,
    d.id,
    p.id,
    {
      type: 'insert',
      id,
      kind: 'line',
      position: { x: 140, y: -50 },
      layerId: p.layers[0].id,
    },
    project.manifest.updatedAt,
  );
  await open(page, fixture);
  const a = page.locator('[data-node-id="' + p.nodes[2].id + '"]');
  await a.click({ modifiers: ['Alt'] });
  // A horizontal SVG line has zero bounding-box height.
  const line = await page.locator('[data-node-id="' + id + '"]').boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.click(line!.x + line!.width / 2, line!.y + line!.height / 2);
  await page.keyboard.up('Shift');
  await a.click({ button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: 'Element properties', exact: true })
    .click();
  const panel = page.getByRole('region', {
    name: 'Format selection',
    exact: true,
  });
  await expect(panel).toBeVisible();
  for (const name of ['Width', 'Height'])
    await expect(panel.getByLabel(name, { exact: true })).toHaveCount(0);
});
