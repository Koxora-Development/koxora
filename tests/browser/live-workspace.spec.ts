import { test, expect, type Page, type Locator } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';
test.setTimeout(60_000);
const button = (root: Page | Locator, name: string) =>
  root.getByRole('button', { name, exact: true });
const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'Diagram source' });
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
  await activateOfficeMenu(page, 'View', 'Editor');
  await expect(editor(page)).toBeVisible();
  await page.locator('.sheet-add').click();
  await expect(page.locator('.workbook-sheet-tabs [role=tab]')).toHaveCount(2);
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
});

test('the live source keeps its last valid preview, line number and draft while switching tabs', async ({
  page,
}) => {
  await create(page);
  await activateOfficeMenu(page, 'View', 'Editor');
  const source = editor(page),
    preview = page.locator('svg.diagram-text-preview');
  await source.fill(graph);
  await expect(preview).toContainText('Build');
  await source.fill(graph + '\ninvalid []<>');
  await expect(page.locator('.source-error').first()).toHaveText('3');
  await expect(page.locator('.source-preview-tools')).toContainText(
    'Last valid preview',
  );
  await expect(preview).toContainText('Build');
  await expect(button(page, 'Apply changes')).toBeDisabled();
  await page.locator('.source-feedback button').click();
  expect(
    await source.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('invalid []<>');
  await source.fill(graph + '\nB --> C[Ship]');
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  await expect(source).toHaveValue(/Ship/);
  await button(page, 'Apply changes').click();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    3,
  );
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await button(page.locator('.office-quickbar'), 'Undo').click();
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  await button(page.locator('.office-quickbar'), 'Redo').click();
  await activateOfficeMenu(page, 'View', 'Editor');
  await expect(source).toHaveValue(/Ship/);
  await expect(page.getByRole('tab', { name: 'AI chat' })).toBeDisabled();
  await expect(page.locator('svg.diagram-text-preview')).toContainText('Ship');
});
test('failed file selection and accidental escape cannot accept or silently discard a draft', async ({
  page,
}) => {
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Import diagram from text');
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
  for (const id of [
    'navigator',
    'properties',
    'editor',
    'chat',
    'title',
    'menu',
    'quick',
    'header',
    'tools',
    'objects',
    'zoom',
    'status',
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
    await button(page.locator('.office-quickbar'), 'Project navigator').click();
  if (!(await properties.isVisible()))
    await button(page.locator('.office-quickbar'), 'Properties').click();
  await expect.poll(() => width(nav)).toBe(232);
  await expect.poll(() => width(properties)).toBe(360);
  await resize(nav, 46);
  await expect.poll(() => width(nav)).toBe(278);
  await resize(properties, -70);
  await expect.poll(() => width(properties)).toBe(430);
  await properties.getByRole('separator').press('ArrowLeft');
  await expect.poll(() => width(properties)).toBe(438);
  const layout = await configure(page);
  await layout.locator('#layout-navigator').selectOption('right');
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
  await expect.poll(() => width(nav)).toBe(278);
  expect((await nav.boundingBox())!.x).toBeGreaterThan(1100);
  await expect(page.locator('.workbook-sheet-tabs')).toBeHidden();
  await expect(page.locator('.sheet-add')).toBeVisible();
  const menu = page.getByRole('menubar');
  expect((await menu.boundingBox())!.y).toBeGreaterThan(850);
  await activateOfficeMenu(page, 'View', 'Editor');
  await editor(page).fill(graph);
  await expect(page.locator('.source-projection')).toContainText('Build');
  await configure(page);
  await button(layout, 'Reset to default').click();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveValue(graph);
  await button(page, 'Apply changes').click();
  await expect.poll(() => width(nav)).toBe(232);
  await expect.poll(() => width(properties)).toBe(360);
  await expect(page.locator('.workbook-sheet-tabs')).toBeVisible();
});
test('dragging the editor to another edge keeps the text draft and saved position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await create(page);
  await activateOfficeMenu(page, 'View', 'Editor');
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
  await button(page, 'Apply changes').click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  const layout = await configure(page);
  await expect(layout.locator('#layout-editor')).toHaveValue('left');
});
