import { hideProperties } from './canvas-layout';
import { test, expect, type Page, type Locator } from './download-test';
import { mkdirSync, readFileSync } from 'node:fs';
import {
  createProject,
  exportProject,
  importProject,
} from '../../packages/project/src/index';
import {
  applyEdit,
  readConnection,
  readRichText,
} from '../../packages/editor-core/src/index';
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true });
async function chooseTool(p: Page, name: string) {
  if (name === 'Line' || name === 'Arrow') {
    await p.locator('[data-ribbon-tab="connections"]').click();
    const previous = p.locator('.connection-page-button').first();
    while (await previous.isEnabled()) await previous.click();
    const tool = p.locator(
      `[data-connection-preset="straight-${name === 'Line' ? 'line' : 'arrow'}"]`,
    );
    const next = p.locator('.connection-page-button').last();
    while (!(await tool.count()) && (await next.isEnabled()))
      await next.click();
    await tool.click();
  } else {
    await p.locator('[data-ribbon-tab="shapes"]').click();
    const tool = p
      .locator('.shape-palette')
      .getByRole('button', { name, exact: true });
    if (!(await tool.count())) {
      const previous = p.locator('.palette-page-button').first();
      while (await previous.isEnabled()) await previous.click();
      const next = p.locator('.palette-page-button').last();
      while (!(await tool.count()) && (await next.isEnabled()))
        await next.click();
    }
    await tool.click();
  }
}
const canvas = (p: Page) => p.locator('.interactive-canvas');
async function menuAction(p: Page, menu: string, action: string) {
  await p
    .getByRole('menubar')
    .getByRole('menuitem', { name: menu, exact: true })
    .click();
  await p
    .getByRole('menu', { name: menu, exact: true })
    .getByRole('menuitem', { name: action, exact: true })
    .click();
}
async function editAction(p: Page, action: string) {
  const expanded = await button(p, 'Restore workspace').isVisible();
  if (expanded) await button(p, 'Restore workspace').click();
  await menuAction(p, 'Edit', action);
  if (expanded) await button(p, 'Expand canvas').click();
}
async function german(p: Page) {
  await button(p, 'Settings…').click();
  await p
    .getByRole('dialog', { name: 'Settings…', exact: true })
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await p
    .getByRole('dialog', { name: 'Einstellungen …', exact: true })
    .getByRole('button', { name: 'Schließen', exact: true })
    .click();
}
const port = (p: Page, id: string, anchor: string) =>
  p.locator(`[data-port-node="${id}"][data-port-anchor="${anchor}"]`);
async function fixture(p: Page) {
  let project = createProject(
    'Acceptance workflow',
    () => crypto.randomUUID(),
    '2026-10-24T12:00:00.000Z',
  );
  const d = project.documents[0],
    page = d.pages[0];
  for (const [i, x] of [-210, 210, -210, 210].entries())
    project = applyEdit(
      project,
      d.id,
      page.id,
      {
        type: 'insert',
        id: crypto.randomUUID(),
        kind: i === 1 ? 'diamond' : 'rectangle',
        text: ['Draft', 'Review', 'Revise', 'Publish'][i],
        position: { x, y: i < 2 ? -100 : 110 },
        layerId: page.layers[0].id,
      },
      project.manifest.updatedAt,
    );
  await p.goto('/');
  await p.setViewportSize({ width: 1440, height: 1100 });
  await button(p, 'Import .koxora').click();
  await p
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'acceptance.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(p.locator('[data-node-id]')).toHaveCount(4);
  await button(p, 'Expand canvas').click();
  return project.documents[0].pages[0].nodes.map((n) => n.id);
}
async function point(p: Page, x: number, y: number) {
  const box = (await canvas(p).boundingBox())!,
    c = JSON.parse((await canvas(p).getAttribute('data-camera'))!);
  return {
    x: box.x + box.width / 2 + (x - c.x) * c.zoom,
    y: box.y + box.height / 2 + (y - c.y) * c.zoom,
  };
}
async function click(p: Page, x: number, y: number) {
  const pos = await point(p, x, y);
  await p.mouse.click(pos.x, pos.y);
}
async function center(locator: Locator) {
  // Wait for layout stability after tool-context rows resize the canvas.
  await locator.hover();
  return locator.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
}
async function drag(
  p: Page,
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(b.x, b.y, { steps: 8 });
  await p.mouse.up();
}
async function exported(p: Page) {
  if (await button(p, 'Restore workspace').isVisible())
    await button(p, 'Restore workspace').click();
  // Expanded-view cleanup restores the background's focusability asynchronously.
  await expect(p.locator('.office-quickbar')).toHaveJSProperty('inert', false);
  // Wait for autosave before checking keyboard activation of Save As.
  await expect(
    p.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
  const exportButton = button(p, 'Download project');
  await expect(exportButton).toBeEnabled();
  await exportButton.focus();
  await expect(exportButton).toBeFocused();
  const download = p.waitForEvent('download');
  await exportButton.press('Enter');
  return importProject(
    new Uint8Array(readFileSync((await (await download).path())!)),
  );
}
async function properties(p: Page, id: string) {
  if (await button(p, 'Restore workspace').isVisible())
    await button(p, 'Restore workspace').click();
  if (!(await p.locator('.objects-panel').isVisible()))
    await button(p, 'Objects').click();
  await p
    .getByRole('combobox', { name: 'Diagram element', exact: true })
    .selectOption(id);
  const panel = p.getByRole('region', {
    name: 'Element properties',
    exact: true,
  });
  await expect(panel).toBeVisible();
  await panel.getByRole('tab', { name: 'Text', exact: true }).click();
  return panel;
}
async function capture(p: Page, name: string) {
  if (process.env.KOXORA_CAPTURE && test.info().project.name === 'chromium') {
    mkdirSync('docs/design/screenshots/phase-2.4', { recursive: true });
    await p.screenshot({
      path: `docs/design/screenshots/phase-2.4/${name}.png`,
      fullPage: true,
    });
  }
}

test('visible explicit ports attach through move, resize, undo, save and offline reopening', async ({
  page,
  context,
}) => {
  const ids = await fixture(page);
  for (const name of ['Connect', 'Edit', 'Cancel tool · Esc'])
    await expect(button(page, name)).toHaveCount(0);
  const repeat = page.getByLabel('Repeat insertion', { exact: true });
  await expect(repeat).toBeVisible();
  await expect(repeat).not.toBeChecked();
  await chooseTool(page, 'Line');
  await expect
    .poll(() =>
      page
        .locator('.connection-port')
        .evaluateAll((buttons) =>
          buttons.map(
            (button) =>
              `${button.getAttribute('data-port-node')}:${button.getAttribute('data-port-anchor')}`,
          ),
        ),
    )
    .toEqual(
      expect.arrayContaining(
        ids.flatMap((id) =>
          ['north', 'east', 'south', 'west'].map((anchor) => `${id}:${anchor}`),
        ),
      ),
    );
  const source = port(page, ids[0], 'east');
  await source.click();
  await expect(source).toHaveAttribute('aria-pressed', 'true');
  const cursor = await point(page, 20, -30);
  await page.mouse.move(cursor.x, cursor.y);
  await expect(page.locator('.connection-preview')).toBeVisible();
  await capture(page, 'connection-ports');
  await port(page, ids[1], 'west').click();
  await expect(page.locator('[data-connection-id]')).toHaveCount(1);
  await expect(page.locator('.scene-arrow')).toHaveCount(0);
  await expect(page.locator('.connection-port')).toHaveCount(0);
  await editAction(page, 'Undo');
  await expect(page.locator('[data-connection-id]')).toHaveCount(0);
  await editAction(page, 'Redo');
  await expect(page.locator('[data-connection-id]')).toHaveCount(1);
  const before = await page.locator('.scene-connection').getAttribute('d');
  await drag(page, await point(page, -210, -100), await point(page, -170, -50));
  await expect(page.locator('.scene-connection')).not.toHaveAttribute(
    'd',
    before!,
  );
  const moved = await page.locator('.scene-connection').getAttribute('d');
  const handle = await center(page.locator('[data-handle="se"]'));
  await drag(page, handle, { x: handle.x + 60, y: handle.y + 30 });
  await expect(page.locator('.scene-connection')).not.toHaveAttribute(
    'd',
    moved!,
  );
  const project = await exported(page),
    model = project.documents[0].pages[0];
  expect(model.nodes).toHaveLength(4);
  expect(readConnection(model.connections[0])).toMatchObject({
    arrow: false,
    sourceAnchor: 'east',
    targetAnchor: 'west',
  });
  expect(model.connections[0]).toMatchObject({
    sourceId: ids[0],
    targetId: ids[1],
  });
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await button(page, 'Open project').click();
  expect((await exported(page)).documents[0].pages[0].connections).toEqual(
    model.connections,
  );
  await chooseTool(page, 'Arrow');
  await port(page, ids[2], 'north').click();
  await port(page, ids[3], 'south').click();
  await expect(page.locator('[data-connection-id]')).toHaveCount(2);
});

test('automatic linking, port drag, invalid targets and cancellation keep free drawings independent', async ({
  page,
}) => {
  const ids = await fixture(page);
  await chooseTool(page, 'Arrow');
  await click(page, -210, -100);
  await click(page, 210, -100);
  await expect(page.locator('[data-connection-id]')).toHaveCount(1);
  await expect(page.locator('.scene-arrow')).toHaveCount(1);
  await chooseTool(page, 'Arrow');
  await click(page, -210, -100);
  await click(page, -210, -100);
  await expect(page.getByRole('alert')).toBeVisible();
  await click(page, 210, -100);
  await expect(page.getByRole('alert')).toContainText('already');
  await page.keyboard.press('Escape');
  await expect(page.locator('.connection-preview')).toHaveCount(0);
  await chooseTool(page, 'Line');
  await port(page, ids[2], 'north').click();
  await chooseTool(page, 'Rectangle');
  await expect(page.locator('.connection-port')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await chooseTool(page, 'Arrow');
  await drag(
    page,
    await center(port(page, ids[2], 'north')),
    await center(port(page, ids[3], 'south')),
  );
  await expect(page.locator('[data-connection-id]')).toHaveCount(2);
  await chooseTool(page, 'Line');
  await drag(page, await point(page, -100, 230), await point(page, 120, 230));
  await expect(page.locator('[data-node-id]')).toHaveCount(5);
  await expect(page.locator('[data-handle="start"]')).toBeVisible();
  const model = (await exported(page)).documents[0].pages[0];
  expect(readConnection(model.connections[0])).toMatchObject({
    sourceAnchor: 'auto',
    targetAnchor: 'auto',
    arrow: true,
  });
  expect(readConnection(model.connections[1])).toMatchObject({
    sourceAnchor: 'north',
    targetAnchor: 'south',
    arrow: true,
  });
  expect(model.nodes.at(-1)?.kind).toBe('line');
});

test('ports keep screen-sized targets, keyboard focus and localized touch or pen access', async ({
  page,
  isMobile,
}) => {
  const ids = await fixture(page);
  await chooseTool(page, 'Arrow');
  const first = port(page, ids[0], 'north');
  await expect(first).toBeVisible();
  await expect(first).toHaveAttribute('tabindex', '0');
  await canvas(page).focus();
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(port(page, ids[0], 'east')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(port(page, ids[0], 'east')).toBeFocused();
  await canvas(page).dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
  await expect(port(page, ids[0], 'east')).toBeFocused();
  expect((await port(page, ids[0], 'east').boundingBox())!.width).toBe(32);
  const target = port(page, ids[1], 'west');
  const portCount = await page.locator('.connection-port').count();
  for (let i = 0; i < portCount; i++) {
    if (await target.evaluate((element) => element === document.activeElement))
      break;
    await page.keyboard.press('ArrowRight');
  }
  await expect(target).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-connection-id]')).toHaveCount(1);
  await expect(canvas(page)).toBeFocused();
  await button(page, 'Restore workspace').click();
  await german(page);
  await button(page, 'Zeichenfläche erweitern').click();
  await button(page, 'Inhalt einpassen').click();
  await chooseTool(page, 'Arrow');
  const a = port(page, ids[2], 'south'),
    b = port(page, ids[3], 'north');
  await expect(a).toHaveAccessibleName('Revise: Verbindungspunkt Unten');
  if (isMobile) {
    await a.tap();
    await b.tap();
  } else {
    // Synthetic pen events have no hardware pointer registered for capture.
    await canvas(page).evaluate((el) => {
      el.setPointerCapture = () => {};
    });
    for (const target of [a, b]) {
      await target.scrollIntoViewIfNeeded();
      const p = await center(target);
      await target.dispatchEvent('pointerdown', {
        pointerId: 7,
        pointerType: 'pen',
        button: 0,
        clientX: p.x,
        clientY: p.y,
      });
      await canvas(page).dispatchEvent('pointerup', {
        pointerId: 7,
        pointerType: 'pen',
        button: 0,
        clientX: p.x,
        clientY: p.y,
      });
    }
  }
  await expect(page.locator('[data-connection-id]')).toHaveCount(2);
});

test('a pending source stays authoritative when the next pointer gesture becomes a drag', async ({
  page,
}) => {
  const ids = await fixture(page);
  await chooseTool(page, 'Arrow');
  await port(page, ids[0], 'east').click();
  const a = await center(port(page, ids[1], 'north')),
    b = await center(port(page, ids[3], 'west'));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await expect(port(page, ids[0], 'east')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.connection-preview')).toBeVisible();
  await page.mouse.up();
  const model = (await exported(page)).documents[0].pages[0];
  expect(model.connections[0]).toMatchObject({
    sourceId: ids[0],
    targetId: ids[3],
  });
  expect(readConnection(model.connections[0])).toMatchObject({
    sourceAnchor: 'east',
    targetAnchor: 'west',
  });
});

test('name and point pickers provide connection access without canvas pointing', async ({
  page,
}) => {
  const ids = await fixture(page);
  await chooseTool(page, 'Line');
  await page.locator('[data-connection-options]').click();
  await page.getByText('Connect by name', { exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Source shape', exact: true })
    .selectOption(ids[0]);
  await page
    .getByRole('combobox', { name: 'Connection point', exact: true })
    .selectOption('south');
  await button(page, 'Use as source').click();
  await page
    .getByRole('combobox', { name: 'Target shape', exact: true })
    .selectOption(ids[1]);
  await page
    .getByRole('combobox', { name: 'Connection point', exact: true })
    .selectOption('north');
  await button(page, 'Use as target').click();
  const model = (await exported(page)).documents[0].pages[0];
  expect(readConnection(model.connections[0])).toMatchObject({
    arrow: false,
    sourceAnchor: 'south',
    targetAnchor: 'north',
  });
});

test('text boxes keep a typed font size when canvas editing closes directly', async ({
  page,
}) => {
  await fixture(page);
  await hideProperties(page);
  await chooseTool(page, 'Text');
  await canvas(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {
    name: 'Edit text on canvas',
    exact: true,
  });
  const editor = dialog.getByRole('textbox', {
    name: 'Label / text',
    exact: true,
  });
  const size = dialog.getByLabel('Text size', { exact: true });
  await expect(editor).toBeFocused();
  await page.keyboard.type('First draft');
  await expect(editor).toHaveText('First draft');
  await editor.fill('');
  await expect(
    dialog.getByRole('combobox', { name: 'Label position', exact: true }),
  ).toHaveCount(0);
  await expect(size).toHaveValue('16');
  await size.press('ControlOrMeta+a');
  await size.pressSequentially('3');
  await expect(size).toHaveValue('3');
  await size.pressSequentially('2');
  await size.press('Enter');
  await expect(editor).toBeFocused();
  await editor.pressSequentially('Text sample');

  const node = page.locator('[data-node-id]').last();
  const id = await node.getAttribute('data-node-id');
  const label = node.locator('.scene-rich-label');
  await expect(label.locator('span').first()).toHaveCSS('font-size', '32px');

  const bounds = await editor.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode();
    if (text?.textContent !== 'Text sample') throw new Error('Missing text');
    const range = document.createRange();
    range.setStart(text, 5);
    range.setEnd(text, 11);
    const rect = range.getBoundingClientRect();
    return { left: rect.left, right: rect.right, y: rect.y + rect.height / 2 };
  });
  await page.mouse.move(bounds.left + 0.5, bounds.y);
  await page.mouse.down();
  await page.mouse.move(bounds.right - 0.5, bounds.y, { steps: 8 });
  await page.mouse.up();
  const selection = () => page.evaluate(() => getSelection()?.toString());
  await expect.poll(selection).toBe('sample');

  const highlighted = editor.locator('.rich-inactive-selection');
  await size.click();
  await expect(size).toBeFocused();
  await expect(highlighted).toHaveText('sample');
  await size.fill('28');
  const sample = label.getByText('sample', { exact: true });
  await expect(sample).toHaveCSS('font-size', '28px');
  await expect(label.locator('span').first()).toHaveCSS('font-size', '32px');

  await dialog.locator('.font-picker summary').click();
  const search = dialog.getByRole('searchbox', { name: 'Search fonts' });
  await expect(search).toBeFocused();
  await expect(highlighted).toHaveText('sample');
  await search.fill('Georgia');
  await dialog.getByRole('button', { name: 'Georgia', exact: true }).click();
  await expect(editor).toBeFocused();
  await expect(highlighted).toHaveCount(0);
  await expect.poll(selection).toBe('sample');
  await expect(sample).toHaveCSS('font-family', /^Georgia,/);

  await editor.press('ControlOrMeta+a');
  await size.fill('28');
  await expect(label.locator('span').first()).toHaveCSS('font-size', '28px');
  await size.press('ControlOrMeta+Enter');
  await expect(dialog).toHaveCount(0);

  await node.dblclick();
  await expect(editor).toBeFocused();
  await expect(size).toHaveValue('28');
  await editor.press('ControlOrMeta+a');
  // WebKit includes the final paragraph break when selecting the whole label.
  await expect.poll(selection).toMatch(/^Text sample\n?$/);
  await size.click();
  await size.press('ControlOrMeta+a');
  await size.pressSequentially('24');
  await expect(size).toHaveValue('24');
  await click(page, -350, 260);
  await expect(dialog).toHaveCount(0);
  await expect(label.locator('span').first()).toHaveCSS('font-size', '24px');
  const { nodes } = (await exported(page)).documents[0].pages[0];
  const saved = nodes.find((item) => item.id === id)!;
  expect(readRichText(saved)?.paragraphs[0].runs).toMatchObject([
    { text: 'Text ', style: { fontSize: 24 } },
    { text: 'sample', style: { fontSize: 24, fontFamily: 'georgia' } },
  ]);
});

test('whole-label typography renders on shapes, text, free lines and connectors and the shortcut reference stays usable', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const ids = await fixture(page);
  await chooseTool(page, 'Line');
  await click(page, -210, -100);
  await click(page, 210, -100);
  const edge = (await page
    .locator('[data-connection-id]')
    .getAttribute('data-connection-id'))!;
  await chooseTool(page, 'Arrow');
  await drag(page, await point(page, -100, 230), await point(page, 100, 230));
  const free = (await page
    .locator('[data-node-id]')
    .last()
    .getAttribute('data-node-id'))!;
  await chooseTool(page, 'Text');
  await canvas(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.canvas-text-dialog')).toHaveCount(0);
  await expect(
    page.locator('.office-properties [contenteditable="true"]'),
  ).toBeFocused();
  await page.keyboard.type('Text sample');
  await expect(page.getByLabel('Label / text', { exact: true })).toHaveText(
    'Text sample',
  );
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toBeFocused();
  const text = (await page
    .locator('[data-node-id]')
    .last()
    .getAttribute('data-node-id'))!;
  for (const id of [ids[0], free, text, edge]) {
    const panel = await properties(page, id);
    const editor = panel.getByRole('textbox', {
      name: 'Label / text',
      exact: true,
    });
    await editor.fill('Release\nGrüße 世界');
    await editor.press('ControlOrMeta+a');
    await panel.locator('.font-picker summary').click();
    await panel
      .locator('.font-menu')
      .getByRole('button', { name: 'Serif', exact: true })
      .click();
    await panel.getByLabel('Text size', { exact: true }).fill('28');
    for (const style of ['Bold', 'Italic', 'Underline'])
      await panel.getByRole('button', { name: style, exact: true }).click();
    await panel
      .getByRole('combobox', { name: 'Text alignment', exact: true })
      .selectOption('right');
    await panel.getByLabel('Text color', { exact: true }).fill('#8b2459');
    if (id === edge) await capture(page, 'text-formatting');
    await editor.press('Control+Enter');
    await expect(panel).toBeVisible();
    const label = page
      .locator(
        `[data-node-id="${id}"] .scene-rich-label span, [data-connection-id="${id}"] .scene-rich-label span`,
      )
      .first();
    await expect(label).toHaveCSS(
      'font-family',
      /^Georgia, "?Times New Roman"?, serif$/,
    );
    await expect(label).toHaveCSS('font-size', '28px');
    await expect(label).toHaveCSS('font-weight', '700');
    await expect(label).toHaveCSS('font-style', 'italic');
    await expect(label).toHaveCSS('text-decoration-line', 'underline');
    await expect(label.locator('..')).toHaveCSS('text-align', 'right');
  }
  await editAction(page, 'Undo');
  await expect(
    page.locator('[data-connection-id] .scene-edge-label'),
  ).toHaveCount(0);
  await editAction(page, 'Redo');
  await expect(
    page.locator('[data-connection-id] .scene-edge-label'),
  ).toBeVisible();
  const exportedProject = await exported(page),
    model = exportedProject.documents[0].pages[0];
  for (const item of [
    model.nodes[0],
    model.nodes.at(-2)!,
    model.nodes.at(-1)!,
    model.connections[0],
  ]) {
    const rich = readRichText(item)!;
    expect(rich.paragraphs[0].align).toBe('right');
    expect(rich.paragraphs[0].runs[0].style).toMatchObject({
      fontFamily: 'serif',
      fontSize: 28,
      fontWeight: 700,
      fontStyle: 'italic',
      textDecoration: 'underline',
    });
  }
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await button(page, 'Open project').click();
  expect((await exported(page)).documents).toEqual(exportedProject.documents);
  await german(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await menuAction(page, 'Hilfe', 'Tastenkürzel');
  await expect(page.getByRole('dialog')).toContainText(/(?:Strg|⌘ Cmd) \+ Z/);
  await page
    .getByRole('searchbox', { name: 'Tastenkürzel suchen' })
    .fill('Verbindung');
  await expect(page.getByRole('dialog')).toContainText('Ports');
  await capture(page, 'shortcuts-small-de');
  await page.keyboard.press('Escape');
  await expect(
    page
      .getByRole('menubar')
      .getByRole('menuitem', { name: 'Hilfe', exact: true }),
  ).toBeFocused();
  await page.getByRole('button', { name: 'Objekte', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Diagrammelement', exact: true })
    .selectOption(text);
  const panel = page.getByRole('region', {
    name: 'Elementeigenschaften',
    exact: true,
  });
  await panel.getByRole('tab', { name: 'Text', exact: true }).click();
  await expect(
    panel.getByRole('group', { name: 'Textformatierung', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: 'Beschriftung / Text', exact: true })
    .click();
  await expect(button(page, 'Fett')).toHaveAttribute('aria-pressed', 'true');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await capture(page, 'text-small-de');
});
