import { test, expect, type Page, type Locator } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';
test.setTimeout(60_000);
const button = (root: Page | Locator, name: string) =>
  root.getByRole('button', { name, exact: true });
const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'Diagram source' });
const pageCode = (page: Page) =>
  page.getByRole('textbox', { name: 'Page code' });
const inspector = (page: Page) =>
  button(page.locator('.office-quickbar'), 'Inspector');
async function openEditor(page: Page) {
  const tab = page
    .locator('.inspector-tabs')
    .getByRole('tab', { name: 'Editor', exact: true });
  if (!(await tab.isVisible())) await inspector(page).click();
  await tab.click();
}
async function openMermaid(page: Page) {
  await openEditor(page);
  await page.locator('.source-toolbar select').selectOption('mmd');
}
async function toggleFromView(page: Page, visible: boolean) {
  await activateOfficeMenu(page, 'View');
  const menu = page.getByRole('menu', { name: 'View', exact: true });
  const toggle = menu.getByRole('menuitemcheckbox', {
    name: 'Inspector',
    exact: true,
  });
  await expect(toggle).toHaveCount(1);
  await expect(toggle).toHaveAttribute('aria-checked', String(visible));
  await expect(menu.getByLabel(/^(Properties|Editor)$/)).toHaveCount(0);
  await toggle.press('Enter');
}
async function create(page: Page) {
  await page.goto('/');
  await button(page, 'New project').click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}
async function configure(page: Page) {
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings…', exact: true });
  await expect(dialog.locator('#layout-pages')).toBeVisible();
  return dialog;
}
const graph = 'flowchart LR\nA[Plan] --> B[Build]';
test('View omits panels and bars hidden in Workspace while keeping a route back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await create(page);
  const toolbar = button(page.locator('.office-quickbar'), 'Objects');
  await toolbar.click();
  const dialog = await configure(page);
  for (const name of [
    'navigator',
    'properties',
    'editor',
    'objects',
    'zoom',
    'tools',
  ])
    await dialog.locator('#layout-' + name).selectOption('hidden');
  await button(dialog, 'Close').click();
  await expect(page.locator('.objects-panel')).toBeHidden();
  await expect(toolbar).toHaveAttribute('aria-pressed', 'false');
  await activateOfficeMenu(page, 'View');
  for (const name of ['Navigation', 'Objects', 'Inspector'])
    await expect(
      page.getByRole('menuitemcheckbox', { name, exact: true }),
    ).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Toolbars' }).press('ArrowRight');
  const menu = page.getByRole('menu', { name: 'Toolbars', exact: true });
  await expect(menu).toBeVisible();
  for (const name of ['Zoom and grid', 'Diagram tools'])
    await expect(
      menu.getByRole('menuitemcheckbox', { name, exact: true }),
    ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page
    .getByRole('menuitem', { name: 'Workspace', exact: true })
    .press('Enter');
  await expect(dialog.locator('#layout-objects')).toHaveValue('hidden');
  await button(dialog, 'Close').click();
  await toolbar.click();
  await expect(
    page.locator('[data-objects="top"] .objects-panel'),
  ).toBeVisible();
  await activateOfficeMenu(page, 'View');
  const item = page.getByRole('menuitemcheckbox', {
    name: 'Objects',
    exact: true,
  });
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await item.press('Enter');
  await expect(page.locator('.objects-panel')).toBeHidden();
});

test('View switches bars temporarily without overwriting positions or losing settings access', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await create(page);
  const dialog = await configure(page);
  await dialog.locator('#layout-quick').selectOption('bottom');
  await button(dialog, 'Close').click();
  const toggle = async (name: string, shown: boolean) => {
    await activateOfficeMenu(page, 'View', 'Toolbars');
    const item = page.getByRole('menuitemcheckbox', { name, exact: true });
    await expect(item).toHaveAttribute('aria-checked', String(shown));
    await item.press('Enter');
  };
  await toggle('Quick access', true);
  await expect(page.locator('.office-quickbar')).toBeHidden();
  await page.locator('.layout-access').click();
  await expect(dialog.locator('#layout-quick')).toHaveValue('bottom');
  await dialog.locator('#layout-zoom').selectOption('top');
  await button(dialog, 'Close').click();
  await expect(page.locator('.office-quickbar')).toBeHidden();
  await toggle('Quick access', false);
  await expect(
    page.locator('[data-quick="bottom"] .office-quickbar'),
  ).toBeVisible();
  await toggle('Page bar', true);
  await expect(page.locator('.workbook-sheetbar')).toHaveCount(0);
  await toggle('Diagram tools', true);
  await expect(page.locator('.element-library')).toBeHidden();
  await toggle('Zoom and grid', true);
  await expect(page.locator('.canvas-navigation')).toBeHidden();
  await configure(page);
  await button(dialog, 'Reset to default').click();
  await button(dialog, 'Close').click();
  await expect(page.locator('.workbook-sheetbar')).toBeVisible();
  await expect(page.locator('.element-library')).toBeVisible();
  await expect(page.locator('.canvas-navigation')).toBeVisible();
});
test('workspace labels open their select without borrowing its hover highlight', async ({
  page,
}) => {
  await create(page);
  const dialog = await configure(page);
  const label = dialog.locator('label[for="layout-editor"]');
  const field = dialog.getByRole('combobox', { name: 'Editor', exact: true });
  await dialog.getByRole('heading', { name: 'Workspace' }).hover();
  const idle = await field.evaluate(
    (el) => getComputedStyle(el).borderTopColor,
  );
  await label.hover();
  await expect(field).toHaveCSS('border-top-color', idle);
  await field.hover();
  await expect(field).not.toHaveCSS('border-top-color', idle);
  await label.click();
  const list = dialog.getByRole('listbox', { name: 'Editor', exact: true });
  await expect(list).toBeFocused();
  await expect(field).not.toHaveCSS('border-top-color', idle);
  await list.press('Escape');
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('outline-style', 'solid');
});
test('View and the quickbar toggle one inspector and restore its selected tab', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await create(page);
  const tabs = page.locator('.inspector-tabs [role=tab]');
  const selected = page.locator('.inspector-tabs [aria-selected=true]');
  await expect(tabs).toHaveText(['Properties', 'Editor']);
  await expect(selected).toHaveText('Properties');
  await openEditor(page);
  await expect(selected).toHaveText('Editor');
  await toggleFromView(page, true);
  await expect(tabs).toHaveCount(0);
  await expect(inspector(page)).toHaveAttribute('aria-pressed', 'false');
  await inspector(page).click();
  await expect(selected).toHaveText('Editor');
  await expect(pageCode(page)).toBeVisible();
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  await inspector(page).click();
  await expect(tabs).toHaveCount(0);
  await toggleFromView(page, false);
  await expect(inspector(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(selected).toHaveText('Properties');
  await expect(pageCode(page)).toHaveCount(0);
});
test('the editor stays with its page and the library respects a newly narrowed window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(button(page, 'New project')).toBeVisible();
  await page.setViewportSize({ width: 760, height: 650 });
  await button(page, 'New project').click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(page.locator('.office-properties')).toHaveCount(0);
  await openEditor(page);
  await expect(pageCode(page)).toBeVisible();
  await page.locator('.sheet-add').click();
  await expect(page.locator('.workbook-sheet-tabs [role=tab]')).toHaveCount(2);
  await expect(pageCode(page)).toHaveCount(0);
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
});

test('live edits keep the canvas, selection and last valid drawing during errors and composition', async ({
  page,
}) => {
  await page.clock.install();
  await create(page);
  await openMermaid(page);
  const source = editor(page);
  const canvas = page.locator('.interactive-canvas');
  const nodes = canvas.locator('[data-node-id]');
  await source.fill(graph);
  await expect(nodes).toHaveCount(2);
  await expect(canvas).toContainText('Build');
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
  await nodes.first().click();
  const id = await nodes.first().getAttribute('data-node-id');
  await source.fill(graph + '\ninvalid []<>');
  await expect(page.locator('.source-error').first()).toHaveText('3');
  await expect(canvas).toContainText('Build');
  await expect(button(page, 'Apply changes')).toHaveCount(0);
  await page.locator('.source-feedback button').click();
  expect(
    await source.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('invalid []<>');
  // Firefox implements Playwright's fill via commitCompositionWith.
  // Replace only the selected error line and keep the composition open.
  const replacement = 'B --> C[Ship]';
  await source.dispatchEvent('compositionstart');
  await source.evaluate((field: HTMLTextAreaElement, data) => {
    field.setRangeText(data);
    field.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        inputType: 'insertCompositionText',
        isComposing: true,
        data,
      }),
    );
  }, replacement);
  await expect(source).toHaveValue(graph + '\n' + replacement);
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  // Check beyond the live editor's 150 ms delay even on fast machines.
  await page.clock.runFor(250);
  await expect(nodes).toHaveCount(2);
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  await expect(source).toHaveValue(/Ship/);
  await source.dispatchEvent('compositionend', { data: replacement });
  await expect(nodes).toHaveCount(3);
  await expect(nodes.first()).toHaveAttribute('data-node-id', id!);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(
    page.locator('.canvas-status, .canvas-disclosure:not([role])'),
  ).toHaveCount(0);
  await button(page.locator('.office-quickbar'), 'Undo').click();
  await expect(nodes).toHaveCount(2);
  await expect(source).toHaveValue(graph);
  await button(page.locator('.office-quickbar'), 'Redo').click();
  await expect(source).toHaveValue(/Ship/);
  await expect(page.getByRole('tab', { name: 'AI chat' })).toHaveCount(0);
  await expect(canvas).toContainText('Ship');
});

for (const [format, sourceText] of [
  ['md', '# Draft\n## Done'],
  ['dot', 'digraph G { a [label="Draft"]; a -> b; }'],
] as const) {
  test(
    'live ' +
      format +
      ' survives canvas editing and rejects a destructive prefix',
    async ({ page }) => {
      await create(page);
      await openEditor(page);
      await page.locator('.source-toolbar select').selectOption(format);
      const source = editor(page),
        canvas = page.locator('.interactive-canvas');
      await source.fill(sourceText);
      await expect(canvas).toContainText('Draft');
      await source.fill(sourceText.replace('Draft', 'Plan'));
      await expect(canvas).toContainText('Plan');
      await canvas.locator('[data-node-id]').first().click();
      await page.keyboard.press('ArrowRight');
      await expect(source).toHaveValue(/Plan/);
      await source.fill(
        format === 'md' ? '# Plan' : 'digraph G { a [label="Plan"]; }',
      );
      await expect(page.locator('.source-editor')).toContainText(
        'create a separate page',
      );
      await button(page, 'Discard draft').click();
      await expect(canvas.locator('[data-node-id]')).toHaveCount(2);
      await expect(source).toHaveValue(sourceText.replace('Draft', 'Plan'));
      await expect(page.locator('.canvas-stage')).not.toHaveAttribute(
        'inert',
        '',
      );
    },
  );
}
test('failed file selection and accidental escape cannot accept or silently discard a draft', async ({
  page,
}) => {
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Import', 'Diagram from text…');
  const dialog = page.getByRole('dialog', { name: 'Import diagram from text' });
  await editor(page).fill(graph);
  await expect(button(dialog, 'New project')).toBeEnabled();
  await dialog.getByLabel('Local file').setInputFiles({
    name: 'invalid.dot',
    mimeType: 'text/plain',
    buffer: Buffer.from([255]),
  });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(button(dialog, 'New project')).toBeDisabled();
  await button(dialog, 'Previous draft').click();
  await expect(button(dialog, 'New project')).toBeEnabled();
  await editor(page).press('Escape');
  const guard = page.getByRole('dialog', { name: 'Unsaved editor draft' });
  await button(guard, 'Cancel').click();
  await expect(editor(page)).toHaveValue(graph);
  await button(dialog, 'New project').click();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    2,
  );
});
test('even with all bars hidden the workspace has a keyboard and a visible reset route', async ({
  page,
}) => {
  await create(page);
  const dialog = await configure(page);
  await expect(dialog.locator('#layout-chat, #layout-status')).toHaveCount(0);
  for (const id of [
    'navigator',
    'properties',
    'editor',
    'title',
    'menu',
    'quick',
    'header',
    'tools',
    'objects',
    'zoom',
    'pages',
  ])
    await dialog.locator('#layout-' + id).selectOption('hidden');
  await button(dialog, 'Close').click();
  await expect(page.getByRole('menubar')).toBeHidden();
  await expect(page.locator('.office-quickbar')).toBeHidden();
  await expect(page.locator('.app-header')).toBeHidden();
  await expect(page.locator('.workbook-sheetbar')).toHaveCount(0);
  await expect(page.locator('.office-properties')).toHaveCount(0);
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await page.locator('.layout-access').click();
  await expect(dialog.locator('#layout-pages')).toHaveValue('hidden');
  await page.keyboard.press('Escape');
  await configure(page);
  await button(dialog, 'Reset to default').click();
  await button(dialog, 'Close').click();
  await expect(page.getByRole('menubar')).toBeVisible();
  await expect(page.locator('.workbook-sheetbar')).toBeVisible();
  await expect(page.locator('.element-library')).toBeVisible();
  await expect(page.locator('.office-quickbar')).toBeVisible();
});
test('resize both sides, move bars independently, dock tabs, hide a section and restore all positions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await create(page);
  const nav = page.locator('.project-sidebar'),
    properties = page.locator('.office-properties').first();
  const width = async (el: Locator) =>
    Math.round((await el.boundingBox())!.width);
  const resize = async (el: Locator, offset: number) => {
    const handle = el.getByRole('separator');
    const rect = (await handle.boundingBox())!;
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + offset, y, { steps: 5 });
    await page.mouse.up();
  };
  if (!(await nav.isVisible()))
    await button(page.locator('.office-quickbar'), 'Navigation').click();
  if (!(await properties.isVisible())) await inspector(page).click();
  await expect.poll(() => width(nav)).toBe(232);
  await expect.poll(() => width(properties)).toBe(360);
  await resize(nav, 46);
  await expect.poll(() => width(nav)).toBe(278);
  await resize(properties, -70);
  await expect.poll(() => width(properties)).toBe(430);
  await properties.getByRole('separator').press('ArrowLeft');
  await expect.poll(() => width(properties)).toBe(438);
  const layout = await configure(page);
  await layout
    .getByRole('combobox', { name: 'Navigation', exact: true })
    .selectOption('right');
  await layout.locator('#layout-properties').selectOption('left');
  await layout.locator('#layout-editor').selectOption('bottom');
  await layout.locator('#layout-zoom').selectOption('top');
  await layout.locator('#layout-quick').selectOption('bottom');
  await layout.locator('#layout-menu').selectOption('bottom');
  await layout.locator('#layout-pages').selectOption('top');
  await layout.getByLabel('Diagram pages').uncheck();
  await button(layout, 'Close').click();
  await expect(page.locator('[data-dock=left]')).toBeVisible();
  await expect(page.locator('[data-dock=bottom]')).toBeVisible();
  await inspector(page).click();
  await expect(page.locator('.office-properties')).toHaveCount(0);
  await toggleFromView(page, false);
  await expect(
    page.locator('[data-dock=left] .inspector-tabs [aria-selected=true]'),
  ).toHaveText('Properties');
  await expect(
    page.locator('[data-dock=bottom] .inspector-tabs [aria-selected=true]'),
  ).toHaveText('Editor');
  await expect.poll(() => width(nav)).toBe(278);
  expect((await nav.boundingBox())!.x).toBeGreaterThan(1100);
  await expect(page.locator('.workbook-sheet-tabs')).toBeHidden();
  await expect(page.locator('.sheet-add')).toBeVisible();
  const menu = page.getByRole('menubar');
  expect((await menu.boundingBox())!.y).toBeGreaterThan(850);
  await openMermaid(page);
  await editor(page).fill(graph);
  await expect(page.locator('.interactive-canvas')).toContainText('Build');
  await configure(page);
  await button(layout, 'Reset to default').click();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveValue(graph);
  await expect(page.locator('.interactive-canvas')).toContainText('Build');
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  await expect.poll(() => width(nav)).toBe(232);
  await expect.poll(() => width(properties)).toBe(360);
  await expect(page.locator('.workbook-sheet-tabs')).toBeVisible();
});
test('dragging the editor to another edge keeps the text draft and saved position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await create(page);
  await openMermaid(page);
  await editor(page).fill(graph);
  const tab = page.getByRole('tab', { name: 'Editor', exact: true });
  const drag = await tab.boundingBox();
  const x = drag!.x + drag!.width / 2,
    y = drag!.y + drag!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 35, y + 18, { steps: 10 });
  const target = page.locator('.dock-targets > [data-edge=left]');
  await expect(target).toBeVisible();
  const drop = await target.boundingBox();
  await page.mouse.move(drop!.x + drop!.width / 2, drop!.y + drop!.height / 2, {
    steps: 12,
  });
  await page.mouse.up();
  await expect(page.locator('[data-dock=left] [role=tab]')).toHaveText(
    'Editor',
  );
  await expect(editor(page)).toHaveValue(graph);
  await expect(page.locator('.interactive-canvas')).toContainText('Build');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  const layout = await configure(page);
  await expect(layout.locator('#layout-editor')).toHaveValue('left');
});

test('a hand-drawn rectangle stays editable in both directions offline', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await create(page);
  await context.setOffline(true);
  const canvas = page.locator('.interactive-canvas');
  await button(page.locator('.shape-palette'), 'Rectangle').click();
  await canvas.click();
  const shape = canvas.locator('[data-node-id]');
  await expect(shape).toHaveCount(1);
  const id = await shape.getAttribute('data-node-id');
  await openMermaid(page);
  const source = editor(page);
  await expect(source).toHaveValue(/n0\[/);
  await source.fill('flowchart LR\n%% Keep\nn0[Plan]');
  await expect(canvas).toContainText('Plan');
  await shape.dblclick();
  const label = page.locator(
    '.canvas-text-dialog [contenteditable="true"][role="textbox"]',
  );
  await label.fill('Completed');
  await label.press('Escape');
  await expect(source).toHaveValue(/%% Keep[\s\S]*n0\[Completed\]/);
  await expect(shape).toHaveAttribute('data-node-id', id!);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});
