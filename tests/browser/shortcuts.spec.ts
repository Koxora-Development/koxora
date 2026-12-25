import { hideProperties } from './canvas-layout';
import { test, expect, type Page, type Locator } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { returnToProjects } from './marketplace-local';

const guide = (page: Page) =>
  page.getByRole('dialog', { name: 'Keyboard shortcuts', exact: true });
async function help(page: Page, trigger: Locator, key = 'F1') {
  await trigger.focus();
  await trigger.press(key);
  await expect(guide(page)).toBeVisible();
  await guide(page).getByRole('searchbox').click();
  await guide(page).getByRole('searchbox').fill('copy');
  await page.keyboard.press('F1');
  await expect(page.locator('.shortcut-dialog[open]')).toHaveCount(1);
  await expect(guide(page).getByRole('searchbox')).toHaveValue('copy');
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await expect(trigger).toBeFocused();
}
const create = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
};
test('F1 and Help work before opening a project, in Marketplace and while searching', async ({
  page,
}) => {
  await page.route('https://koxora.app/marketplace/**', (r) => r.abort());
  await page.goto('/');
  const start = page.locator('.start-actions button').first();
  await help(page, start);
  await help(page, start, '?');
  await activateOfficeMenu(page, 'Help', 'Keyboard shortcuts');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  const search = page.getByRole('searchbox', { name: 'Search Marketplace' });
  await search.pressSequentially('network?');
  await expect(search).toHaveValue('network?');
  await expect(guide(page)).toHaveCount(0);
  await help(page, search);
  await expect(search).toHaveValue('network?');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await expect(search).toHaveValue('');
  await expect(page.locator('.interactive-canvas')).toHaveCount(0);
});
test('F1 returns to the toolbar, navigator, tabs, name field, canvas and expanded workbench', async ({
  page,
}) => {
  test.setTimeout(65000);
  await page.setViewportSize({ width: 1450, height: 910 });
  await create(page);
  await help(page, page.getByRole('treeitem', { selected: true }));
  await help(page, page.locator('.office-menubar button').first());
  await help(page, page.locator('.office-quickbar button').first());
  await help(page, page.locator('[data-sheet-id]').first());
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  const title = await name.inputValue();
  await name.fill('Draft name');
  await help(page, name);
  await expect(name).toHaveValue('Draft name');
  await name.press('Escape');
  await expect(name).toHaveValue(title);
  await help(page, page.locator('.interactive-canvas'));
  await page
    .getByRole('button', { name: 'Expand canvas', exact: true })
    .click();
  await help(page, page.locator('.expanded-workbench-tools button').first());
  await expect(page.locator('.canvas-expanded')).toBeVisible();
});
test('editing works from app controls without stealing native text keys or changing hidden pages', async ({
  page,
}) => {
  await page.route('https://koxora.app/marketplace/**', (r) => r.abort());
  await page.setViewportSize({ width: 1460, height: 900 });
  await create(page);
  const canvas = page.locator('.interactive-canvas');
  const nodes = canvas.locator('[data-node-id]');
  await page
    .locator('.shape-palette')
    .getByRole('button', { name: 'Rectangle', exact: true })
    .click();
  await canvas.press('Enter');
  await expect(nodes).toHaveCount(1);
  const quick = page.locator('.office-quickbar button').first();
  await quick.press('Control+a');
  await quick.press('Control+d');
  await expect(nodes).toHaveCount(2);
  await quick.press('Control+z');
  await expect(nodes).toHaveCount(1);
  await quick.press('Control+Shift+z');
  await expect(nodes).toHaveCount(2);
  // A Ukrainian keyboard layout can be active in any interface language.
  await canvas.focus();
  await canvas.dispatchEvent('keydown', {
    key: 'я',
    code: 'KeyZ',
    ctrlKey: true,
  });
  await expect(nodes).toHaveCount(1);
  await quick.focus();
  await quick.dispatchEvent('keydown', {
    key: 'н',
    code: 'KeyY',
    metaKey: true,
  });
  await expect(nodes).toHaveCount(2);
  const tab = page.locator('[data-sheet-id]').first();
  await tab.press('Meta+z');
  await expect(nodes).toHaveCount(1);
  await tab.press('Control+y');
  await expect(nodes).toHaveCount(2);
  await quick.press('Control+a');
  await quick.press('Control+c');
  await quick.press('Control+v');
  await expect(nodes).toHaveCount(4);
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Keep this?');
  await name.dispatchEvent('keydown', {
    key: 'я',
    code: 'KeyZ',
    ctrlKey: true,
  });
  await expect(nodes).toHaveCount(4);
  await name.press('Control+a');
  await name.press('Delete');
  await expect(name).toHaveValue('');
  await expect(name).toBeFocused();
  await name.press('Control+z');
  await expect(name).toHaveValue('Keep this?');
  await expect(nodes).toHaveCount(4);
  await name.press('Escape');
  await quick.press('Backspace');
  await expect(nodes).toHaveCount(4);
  await canvas.press('Control+a');
  await canvas.press('Delete');
  await expect(nodes).toHaveCount(0);
  await canvas.press('Control+z');
  await expect(nodes).toHaveCount(4);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await expect(
    page
      .locator('.office-quickbar')
      .getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();
  await quick.press('Control+z');
  await page.getByRole('treeitem', { selected: true }).press('Control+z');
  await returnToProjects(page);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(nodes).toHaveCount(4);
});

test('F1 preserves the focused rich text editor and its undo stack', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1460, height: 910 });
  await create(page);
  await page
    .locator('.shape-palette')
    .getByRole('button', { name: 'Rectangle', exact: true })
    .click();
  await page.locator('.interactive-canvas').press('Enter');
  await hideProperties(page);
  await page.locator('[data-node-id]').dblclick();
  const field = page.locator('.canvas-text-dialog [contenteditable=true]');
  await field.press('Control+a');
  await page.keyboard.type('Why?');
  await expect(field).toHaveText('Why?');
  await help(page, field);
  await expect(field).toHaveText('Why?');
  await page.keyboard.type(' Next');
  await expect(field).toHaveText('Why? Next');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  const selected = () =>
    field.evaluate(() => document.getSelection()?.toString());
  await expect.poll(selected).toBe('xt');
  await help(page, field);
  await expect.poll(selected).toBe('xt');
  await page.keyboard.type('w');
  await expect(field).toHaveText('Why? New');
  await field.press('Control+z');
  await expect(page.locator('[data-node-id]')).toHaveCount(1);
  await expect(field).not.toHaveText('Why? New');
});
