import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  createProject,
  exportProject,
  type Project,
} from '../../packages/project/src/index';
import { applyWorkbook } from '../../packages/editor-core/src/index';
const now = '2026-12-10T00:00:00.000Z';
const makeProject = (name: string) => createProject(name, randomUUID, now);
const item = (page: Page, id: string) => page.locator(`[data-tree-id="${id}"]`);
const nameField = (page: Page) =>
  page.getByRole('textbox', { name: 'Project name', exact: true });
async function open(page: Page, project: Project) {
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'project.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(nameField(page)).toHaveValue(project.manifest.title);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
}
async function setup(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await page.goto('/');
  const destination = applyWorkbook(
    makeProject('Archive'),
    { type: 'newDocument', title: 'Reference' },
    randomUUID,
    now,
  );
  const source = makeProject('Work');
  source.documents[0].title = 'Planning';
  source.documents[0].pages[0].title = 'Launch';
  await open(page, destination);
  await open(page, source);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  return { destination, source };
}
test('moves a single page into a chosen document offline, retains a draft and reopens both', async ({
  page,
  context,
}) => {
  const { source, destination } = await setup(page);
  await context.setOffline(true);
  const original = source.documents[0].pages[0];
  const row = item(page, original.id);
  const dialog = page.getByRole('dialog');
  await nameField(page).fill('Work draft');
  await row.press('Shift+F10');
  await page
    .getByRole('menuitem', { name: 'Move to another project…' })
    .click();
  await expect(dialog).toContainText('blank page');
  await expect(dialog.getByLabel('Destination project')).toHaveValue(
    destination.manifest.projectId,
  );
  await dialog
    .getByLabel('Destination document')
    .selectOption(destination.documents[0].id);
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(nameField(page)).toHaveValue('Archive');
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(item(page, destination.documents[0].id)).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await item(page, source.manifest.projectId).click();
  await expect(nameField(page)).toHaveValue('Work draft');
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('treeitem', { selected: true })).toContainText(
    'Page 1',
  );
  await page.reload();
  await page
    .locator('.project-card')
    .filter({ hasText: 'Archive' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(row).toContainText('Launch');
});
test('dropping a document needs confirmation, supports cancel and keeps all pages', async ({
  page,
}) => {
  const { source, destination } = await setup(page);
  const doc = item(page, source.documents[0].id);
  await page.getByRole('button', { name: 'New page', exact: true }).click();
  await expect(page.getByRole('treeitem', { selected: true })).toContainText(
    'Page 2',
  );
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const drop = item(page, destination.manifest.projectId);
  await doc.press('Shift+F10');
  await page
    .getByRole('menuitem', { name: 'Move to another project…' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('blank document');
  await dialog.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(doc).toBeFocused();
  // Start the native drag at the row and enter the destination directly.
  await doc.dragTo(drop);
  await expect(dialog).toContainText('blank document');
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(nameField(page)).toHaveValue('Archive');
  await expect(doc).toBeVisible();
  await expect(item(page, source.documents[0].pages[0].id)).toContainText(
    'Launch',
  );
  await expect(page.getByRole('treeitem', { selected: true })).toContainText(
    'Page 2',
  );
  await item(page, source.manifest.projectId).click();
  await expect(nameField(page)).toHaveValue('Work');
  await expect(doc).toHaveCount(0);
  await expect(page.getByRole('treeitem', { selected: true })).toContainText(
    'Page 1',
  );
});
test('a concurrent destination edit cancels both writes', async ({
  page,
  context,
}) => {
  const { source, destination } = await setup(page);
  const row = item(page, source.documents[0].pages[0].id);
  await row.dragTo(item(page, destination.manifest.projectId));
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Destination document')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await other
    .locator('.project-card')
    .filter({ hasText: 'Archive' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await nameField(other).fill('Renamed archive');
  await nameField(other).press('Enter');
  await expect(other.locator('.save-status')).toHaveText(
    'Saved on this device',
  );
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('changed elsewhere');
  await dialog.press('Escape');
  await expect(row).toBeVisible();
  await row.press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'Page actions: Launch' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await menu
    .getByRole('menuitem', { name: 'Move to another project…' })
    .click();
  await expect(
    dialog.getByLabel('Destination project').locator('option:checked'),
  ).toHaveText('Renamed archive');
  await dialog.press('Escape');
  await page.reload();
  await expect(
    page.locator('.project-card').filter({ hasText: 'Renamed archive' }),
  ).toBeVisible();
  await page
    .locator('.project-card')
    .filter({ hasText: 'Work' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(row).toBeVisible();
});

test('expands without activating and drops at the chosen gap, including from the inactive tree', async ({
  page,
  context,
}) => {
  const { source, destination } = await setup(page);
  await context.setOffline(true);
  const project = item(page, destination.manifest.projectId);
  const doc = destination.documents[1];
  const preview = (id: string) =>
    item(page, destination.manifest.projectId + ':' + id);
  // The previously imported project can still be expanded.
  await project.press('ArrowLeft');
  await project.press('ArrowRight');
  await expect(project).toBeFocused();
  await expect(project).toHaveAttribute('aria-expanded', 'true');
  await preview(doc.id).press('ArrowRight');
  const target = preview(doc.pages[0].id);
  await expect(target).toBeVisible();
  await expect(item(page, source.manifest.projectId)).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(nameField(page)).toHaveValue('Work');
  const from = item(page, source.documents[0].pages[0].id);
  await from.dragTo(target, { targetPosition: { x: 40, y: 3 } });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Destination document')).toHaveValue(doc.id);
  await expect(dialog.getByLabel('Position')).toHaveValue('0');
  await dialog.press('Escape');
  await expect(from).toBeVisible();
  await target.dragTo(from, { targetPosition: { x: 40, y: 3 } });
  await expect(dialog.getByLabel('Position')).toHaveValue('0');
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(nameField(page)).toHaveValue('Work');
  await expect(item(page, doc.pages[0].id)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(preview(doc.pages[0].id)).toHaveCount(0);
  await expect(
    page.locator(
      '[data-project-id="' +
        destination.manifest.projectId +
        '"][data-kind="page"]',
    ),
  ).toContainText('Page 1');
  await expect(
    page.locator('.tree-row[data-current="true"][data-kind="page"]'),
  ).toHaveCount(1);
  await page.reload();
  await page
    .locator('.project-card')
    .filter({ hasText: 'Work' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(
    page.locator('.tree-row[data-kind="page"] .tree-item').first(),
  ).toHaveAttribute('data-tree-id', doc.pages[0].id);
});

test('a centre drop takes the sibling position in either direction and edges select gaps', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await page.goto('/');
  let project = makeProject('Order');
  const documentId = project.documents[0].id;
  for (const title of ['Second', 'Third'])
    project = applyWorkbook(
      project,
      { type: 'newPage', documentId, title },
      randomUUID,
      now,
    );
  await open(page, project);
  const rows = page.locator('.tree-row[data-kind="page"] .tree-item');
  const names = rows.locator('.tree-name');
  const [first, second, third] = project.documents[0].pages.map((p) => p.title);
  await rows.nth(0).dragTo(rows.nth(1));
  await expect(names).toHaveText([second, first, third]);
  await rows.nth(1).dragTo(rows.nth(0));
  await expect(names).toHaveText([first, second, third]);
  await rows.nth(0).dragTo(rows.nth(2), { targetPosition: { x: 40, y: 3 } });
  await expect(names).toHaveText([second, first, third]);
  const box = await rows.nth(0).boundingBox();
  await rows.nth(2).dragTo(rows.nth(0), {
    targetPosition: { x: 40, y: box!.height - 3 },
  });
  await expect(names).toHaveText([second, third, first]);
});

test('drops a whole document before a specific sibling and reopens the saved order', async ({
  page,
}) => {
  const { source, destination } = await setup(page);
  const project = item(page, destination.manifest.projectId);
  await project.press('ArrowLeft');
  await project.press('ArrowRight');
  const sibling = destination.documents[1];
  const before = item(page, destination.manifest.projectId + ':' + sibling.id);
  await expect(before).toBeVisible();
  await page.locator('.interactive-canvas').focus();
  await item(page, source.documents[0].id).dragTo(before, {
    targetPosition: { x: 38, y: 3 },
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Position')).toHaveValue('1');
  await expect(dialog.locator('option:checked').last()).toContainText(
    'Before Reference',
  );
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(nameField(page)).toHaveValue('Archive');
  const documents = page.locator(
    '.tree-row[data-kind="document"][data-project-id="' +
      destination.manifest.projectId +
      '"] .tree-item',
  );
  const order = [destination.documents[0].title, 'Planning', 'Reference'];
  await expect(documents).toHaveText(order);
  await page.reload();
  await page
    .locator('.project-card')
    .filter({ hasText: 'Archive' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(documents).toHaveText(order);
});

test('disclosing another project and document preserves an unfinished keyboard stroke', async ({
  page,
}) => {
  const { destination } = await setup(page);
  const project = item(page, destination.manifest.projectId);
  await project.press('ArrowLeft');
  await page.locator('[data-ribbon-tab="drawing"]').click();
  await page.getByRole('button', { name: 'Freehand pen', exact: true }).click();
  const canvas = page.locator('.interactive-canvas');
  await canvas.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await page
    .locator(
      '.tree-row[data-project-id="' +
        destination.manifest.projectId +
        '"] > button.tree-disclosure',
    )
    .click();
  await expect(canvas).toBeFocused();
  await item(
    page,
    destination.manifest.projectId + ':' + destination.documents[0].id,
  ).click();
  await expect(canvas).toBeFocused();
  await expect(nameField(page)).toHaveValue('Work');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await expect(
    canvas.locator('[data-node-id]:not([data-node-id="preview"])'),
  ).toHaveCount(1);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});
