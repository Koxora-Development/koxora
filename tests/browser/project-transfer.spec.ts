import { savedDraft } from './saved-draft';
import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  createProject,
  exportProject,
  serializeProject,
  type Project,
} from '../../packages/project/src/index';
import { applyEdit, applyWorkbook } from '../../packages/editor-core/src/index';
const now = '2026-12-10T00:00:00.000Z';
const makeProject = (name: string) => createProject(name, randomUUID, now);
const item = (page: Page, id: string) => page.locator(`[data-tree-id="${id}"]`);
const nameField = (page: Page) =>
  page.getByRole('textbox', { name: 'Project name', exact: true });
const rowsOf = (page: Page, project: Project, kind: 'page' | 'document') =>
  page.locator(
    `.tree-row[data-project-id="${project.manifest.projectId}"][data-kind="${kind}"] .tree-item`,
  );
async function reopen(page: Page, title: string) {
  await page.reload();
  await page
    .locator('.project-card')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(nameField(page)).toHaveValue(title);
}
async function expandArchive(page: Page, destination: Project) {
  const project = item(page, destination.manifest.projectId);
  await project.press('ArrowLeft');
  await project.press('ArrowRight');
  await expect(project).toHaveAttribute('aria-expanded', 'true');
  await expect(rowsOf(page, destination, 'document')).toHaveCount(
    destination.documents.length,
  );
}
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
    .press('Enter');
  await expect(dialog).toContainText('blank page');
  await expect(dialog.getByLabel('Destination project')).toHaveValue(
    destination.manifest.projectId,
  );
  await dialog
    .getByLabel('Destination document')
    .selectOption(destination.documents[0].id);
  await dialog.getByLabel('Position').selectOption('0');
  const submit = dialog.getByRole('button', { name: 'Move', exact: true });
  await expect(submit).toBeEnabled();
  await submit.press('Enter');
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
  await reopen(page, 'Archive');
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(rowsOf(page, destination, 'page').first()).toHaveAttribute(
    'data-page-id',
    original.id,
  );
  await expect(row).toContainText('Launch');
});
test('the keyboard move can be cancelled and a direct document drop keeps all pages', async ({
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
  await expect(nameField(page)).toHaveValue('Archive');
  await expect(dialog).toHaveCount(0);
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
test('dropping on a stale destination preview cancels both writes', async ({
  page,
  context,
}) => {
  const { source, destination } = await setup(page);
  const row = item(page, source.documents[0].pages[0].id);
  await expandArchive(page, destination);
  const target = rowsOf(page, destination, 'document').last();
  await expect(target).toHaveText('Reference');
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
  await other.close();
  await row.dragTo(target);
  await expect(page.getByRole('alert')).toContainText('changed elsewhere');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCount(0);
  await expect(nameField(page)).toHaveValue('Work');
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
  await reopen(page, 'Renamed archive');
  const reference = destination.documents[1];
  await item(page, reference.id).press('ArrowRight');
  await expect(item(page, reference.pages[0].id)).toBeVisible();
  await expect(row).toHaveCount(0);
  await item(page, source.manifest.projectId).click();
  await expect(nameField(page)).toHaveValue('Work');
  await expect(row).toBeVisible();
});

test('an offline drop from a preview inserts before the chosen page without a dialog', async ({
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
  await expandArchive(page, destination);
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
  await target.dragTo(from, { targetPosition: { x: 40, y: 3 } });
  await expect(item(page, doc.pages[0].id)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(nameField(page)).toHaveValue('Work');
  await expect(preview(doc.pages[0].id)).toHaveCount(0);
  await expect(rowsOf(page, destination, 'page')).toContainText('Page 1');
  await expect(
    page.locator('.tree-row[data-current="true"][data-kind="page"]'),
  ).toHaveCount(1);
  await reopen(page, 'Work');
  await expect(rowsOf(page, source, 'page').first()).toHaveAttribute(
    'data-tree-id',
    doc.pages[0].id,
  );
});

async function openOrderedPages(page: Page, titles: string[]) {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await page.goto('/');
  let project = makeProject('Order');
  const documentId = project.documents[0].id;
  for (const title of titles)
    project = applyWorkbook(
      project,
      { type: 'newPage', documentId, title },
      randomUUID,
      now,
    );
  await open(page, project);
  return project;
}

test('a centre drop takes the sibling position in either direction and edges select gaps', async ({
  page,
}) => {
  const project = await openOrderedPages(page, ['Second', 'Third']);
  const rows = rowsOf(page, project, 'page');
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
  await expandArchive(page, destination);
  const sibling = destination.documents[1];
  const before = item(page, destination.manifest.projectId + ':' + sibling.id);
  await expect(before).toBeVisible();
  await page.locator('.interactive-canvas').focus();
  await item(page, source.documents[0].id).dragTo(before, {
    targetPosition: { x: 38, y: 3 },
  });
  await expect(nameField(page)).toHaveValue('Archive');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const documents = rowsOf(page, destination, 'document');
  const order = [destination.documents[0].title, 'Planning', 'Reference'];
  await expect(documents).toHaveText(order);
  await reopen(page, 'Archive');
  await expect(documents).toHaveText(order);
});

test('dropping on a page in another project inserts directly into that document', async ({
  page,
}) => {
  const { source, destination } = await setup(page);
  await expandArchive(page, destination);
  const doc = destination.documents[1];
  const preview = (id: string) =>
    item(page, destination.manifest.projectId + ':' + id);
  await preview(doc.id).press('ArrowRight');
  const anchor = preview(doc.pages[0].id);
  await expect(anchor).toBeVisible();
  const moved = item(page, source.documents[0].pages[0].id);
  const box = await anchor.boundingBox();
  await moved.dragTo(anchor, { targetPosition: { x: 40, y: box!.height - 3 } });
  await expect(nameField(page)).toHaveValue('Archive');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(moved).toHaveAttribute('aria-selected', 'true');
  const pages = rowsOf(page, destination, 'page').locator('.tree-name');
  await expect(pages).toHaveText([doc.pages[0].title, 'Launch']);
  await reopen(page, 'Archive');
  await expect(pages).toHaveText([doc.pages[0].title, 'Launch']);
});

test('dragging a project changes the saved tree order without opening a different project', async ({
  page,
}) => {
  await setup(page);
  const projects = page.locator('.tree-row[data-kind="project"] .tree-item');
  const names = projects.locator('.tree-name');
  await expect(projects).toHaveCount(2);
  // Import timestamps can tie. Reverse the actual visible order.
  const reversed = (await names.allTextContents()).reverse();
  await projects.last().dragTo(projects.first(), {
    targetPosition: { x: 40, y: 3 },
  });
  await expect(names).toHaveText(reversed);
  await expect(nameField(page)).toHaveValue('Work');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await reopen(page, 'Work');
  await expect(names).toHaveText(reversed);
});

test('reorders documents in an inactive project without taking over the editor', async ({
  page,
}) => {
  const { source, destination } = await setup(page);
  await expandArchive(page, destination);
  const documents = rowsOf(page, destination, 'document');
  const names = documents.locator('.tree-name');
  const reversed = destination.documents.map((doc) => doc.title).reverse();
  await documents.first().dragTo(documents.last());
  await expect(names).toHaveText(reversed);
  await expect(nameField(page)).toHaveValue('Work');
  await expect(item(page, source.documents[0].pages[0].id)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await reopen(page, 'Archive');
  await expect(names).toHaveText(reversed);
});

test('dragging selected siblings preserves tree order, adjusts the gap and undoes in one step', async ({
  page,
}) => {
  const project = await openOrderedPages(page, [
    'Second',
    'Third',
    'Fourth',
    'Fifth',
  ]);
  const [first, second, third, fourth, fifth] = project.documents[0].pages;
  const names = rowsOf(page, project, 'page').locator('.tree-name');
  // Select in reverse order. Both selected rows precede the target gap.
  await item(page, third.id).click({ modifiers: ['Control'] });
  await item(page, first.id).click({ modifiers: ['Control'] });
  await expect(page.locator('.studio-navigator .batch-actions')).toContainText(
    '2 selected',
  );
  await item(page, first.id).dragTo(item(page, fifth.id), {
    targetPosition: { x: 40, y: 3 },
  });
  await expect(names).toHaveText([
    second.title,
    fourth.title,
    first.title,
    third.title,
    fifth.title,
  ]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await item(page, first.id).press('Control+z');
  await expect(names).toHaveText(
    project.documents[0].pages.map((p) => p.title),
  );
});

for (const state of ['active', 'inactive'] as const) {
  test(`the ${state} project's context menu creates a named document after confirmation`, async ({
    page,
  }) => {
    const { source, destination } = await setup(page);
    const project = state === 'active' ? source : destination;
    await item(page, project.manifest.projectId).click({ button: 'right' });
    await page
      .getByRole('menuitem', { name: 'New document', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: 'New document' });
    await dialog.getByLabel('Name', { exact: true }).fill('Site survey');
    const docs = rowsOf(page, project, 'document');
    const created = docs.filter({ hasText: 'Site survey' });
    await expect(created).toHaveCount(0);
    await dialog
      .getByRole('button', { name: 'New document', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(nameField(page)).toHaveValue(project.manifest.title);
    await expect(created).toHaveAttribute('aria-expanded', 'true');
    await expect(docs).toHaveCount(project.documents.length + 1);
    const activePage = rowsOf(page, project, 'page').and(
      page.getByRole('treeitem', { selected: true }),
    );
    await expect(activePage).toBeVisible();
    const pageId = await activePage.getAttribute('data-page-id');
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
    await reopen(page, project.manifest.title);
    await expect(created).toHaveAttribute('aria-expanded', 'true');
    await expect(activePage).toHaveAttribute('data-page-id', pageId!);
  });

  test(`the ${state} document menu immediately opens a new page in the chosen document`, async ({
    page,
  }) => {
    const { source, destination } = await setup(page);
    const project = state === 'active' ? source : destination;
    const doc = project.documents[0];
    if (state === 'inactive') await expandArchive(page, destination);
    // Archive last opened its second document. The menu targets the first.
    const row = rowsOf(page, project, 'document').first();
    await expect(row.locator('.tree-name')).toHaveText(doc.title);
    await row.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'New page', exact: true }).click();
    await expect(nameField(page)).toHaveValue(project.manifest.title);
    const selected = page
      .getByRole('treeitem', { selected: true })
      .locator('.tree-name');
    await expect(selected).toHaveText('Page 2');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(item(page, doc.pages[0].id)).toBeVisible();
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
    await reopen(page, project.manifest.title);
    await expect(
      rowsOf(page, project, 'page').locator('.tree-name'),
    ).toHaveText([doc.pages[0].title, 'Page 2']);
    await expect(selected).toHaveText('Page 2');
  });
}

test('moving the only page to a sibling document leaves a blank page and undoes as one edit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await page.goto('/');
  let project = applyWorkbook(
    makeProject('Notebook'),
    { type: 'newDocument', title: 'Field notes' },
    randomUUID,
    now,
  );
  const [target, source] = project.documents;
  const original = source.pages[0];
  const shapeId = randomUUID();
  project = applyEdit(
    project,
    source.id,
    original.id,
    {
      type: 'insert',
      kind: 'rectangle',
      id: shapeId,
      position: { x: 0, y: 0 },
      layerId: original.layers[0].id,
      text: 'Keep me',
    },
    now,
  );
  await open(page, project);
  const shape = page.locator(`.interactive-canvas [data-node-id="${shapeId}"]`);
  await expect(shape).toBeVisible();
  const moved = item(page, original.id);
  const targetRow = item(page, target.id);
  await targetRow.press('ArrowRight');
  await moved.dragTo(targetRow);
  const pages = rowsOf(page, project, 'page');
  await expect(pages.locator('.tree-name')).toHaveText([
    target.pages[0].title,
    original.title,
    'Page 1',
  ]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(pages.nth(1)).toHaveAttribute('data-page-id', original.id);
  const replacement = pages.last();
  await expect(replacement).not.toHaveAttribute('data-page-id', original.id);
  await replacement.click();
  await expect(replacement).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    0,
  );
  await replacement.press('Control+z');
  await expect(pages.locator('.tree-name')).toHaveText([
    target.pages[0].title,
    original.title,
  ]);
  await targetRow.press('ArrowLeft');
  await expect(moved).toBeVisible();
  await moved.click();
  await expect(shape).toBeVisible();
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

test('a stale window warns before saving draft text under a moved page’s old project', async ({
  page,
  context,
}) => {
  const { source } = await setup(page);
  const other = await context.newPage();
  await other.setViewportSize(page.viewportSize()!);
  await other.goto('/');
  await other
    .locator('.project-card')
    .filter({ hasText: 'Work' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await other.getByRole('tab', { name: 'Editor', exact: true }).click();
  const code = other.getByRole('textbox', { name: 'Page code' });
  await expect(code).toBeEditable();
  await context.setOffline(true);
  await item(page, source.documents[0].pages[0].id).press('Shift+F10');
  await page
    .getByRole('menuitem', { name: 'Move to another project…' })
    .press('Enter');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Move', exact: true })
    .click();
  await expect(nameField(page)).toHaveValue('Archive');
  const draft = '{"title":"Still here"';
  await code.fill(draft);
  await expect(
    other.getByText(
      'Draft recovery is unavailable. Copy your text before leaving.',
    ),
  ).toBeVisible();
  await expect(code).toHaveValue(draft);
  await other.close();
});

test('a project move preserves pending drafts for individual pages and whole documents', async ({
  page,
  context,
}) => {
  const { source } = await setup(page);
  await context.setOffline(true);
  const doc = source.documents[0];
  const editor = page.getByRole('tab', { name: 'Editor', exact: true });
  const panel = page.getByRole('group', { name: 'Unsaved editor draft' });
  await editor.click();
  const draft = '{"title":"Keep my unfinished work"';
  await page.getByRole('textbox', { name: 'Page code' }).fill(draft);
  await savedDraft(page, draft);
  const dialog = page.getByRole('dialog');
  async function move(id: string) {
    await item(page, id).press('Shift+F10');
    await page
      .getByRole('menuitem', { name: 'Move to another project…' })
      .press('Enter');
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  }
  for (const id of [doc.pages[0].id, doc.id]) {
    await reopen(page, 'Work');
    await move(id);
    await expect(dialog.getByRole('alert')).toContainText('local editor draft');
    await expect(dialog.getByRole('alert')).toContainText(
      'Work › Planning › Launch',
    );
    await expect(dialog.getByRole('alert')).not.toContainText(draft);
    await dialog.press('Escape');
    await expect(page.locator('.notification.error')).toContainText(
      'Work › Planning › Launch',
    );
    await expect(nameField(page)).toHaveValue('Work');
    await editor.click();
    await expect(panel.getByRole('textbox')).toHaveValue(draft);
  }
  await panel.getByRole('button', { name: 'Discard draft' }).click();
  await expect(panel).toHaveCount(0);
  await move(doc.id);
  await expect(nameField(page)).toHaveValue('Archive');
  await expect(item(page, doc.pages[0].id)).toBeVisible();
});

type Failure = 'storage' | 'conflict' | 'partial';

async function openDesktopSource(
  page: Page,
  source: Project,
  failure: Failure,
  waitForRejection?: () => Promise<void>,
) {
  if (waitForRejection)
    await page.exposeFunction('waitForRejection', waitForRejection);
  await page.setViewportSize({ width: 1500, height: 1100 });
  const projects = [source, makeProject('Archive')];
  const initial = await Promise.all(
    projects.map(
      async (project) =>
        [
          project.manifest.projectId,
          JSON.stringify({
            current: await serializeProject(project),
            previous: null,
          }),
        ] as const,
    ),
  );
  await page.addInitScript(
    ({ failure, initial }) => {
      const records = new Map<string, string>(
        JSON.parse(sessionStorage.getItem('records') ?? 'null') ?? initial,
      );
      function save(id: string, value: string) {
        records.set(id, value);
        sessionStorage.setItem('records', JSON.stringify([...records]));
      }
      Object.assign(window, {
        __TAURI__: {
          core: {
            invoke: async (
              command: string,
              args: Record<string, unknown> = {},
            ) => {
              if (command === 'storage_status')
                return { directory: '/test/projects-v1', firstRun: false };
              if (command === 'appimage_integration')
                return { available: false };
              if (command === 'project_open_next') return null;
              if (command === 'project_list') return [...records.keys()];
              const id = args.id as string;
              if (command === 'project_read') return records.get(id) ?? null;
              if (command === 'project_write') {
                if ((records.get(id) ?? null) !== args.expected)
                  throw 'conflict';
                return save(id, args.value as string);
              }
              if (command === 'project_transfer') {
                const controls = window as Window & {
                  waitForRejection?: () => Promise<void>;
                };
                await controls.waitForRejection?.();
                const source = args.source as { id: string; value: string };
                const destination = args.destination as {
                  id: string;
                  value: string;
                };
                if (failure === 'partial')
                  save(destination.id, destination.value);
                if (failure === 'conflict') save(source.id, source.value);
                throw failure;
              }
              throw 'storage';
            },
          },
        },
      });
    },
    { failure, initial },
  );
  await page.goto('/');
  await page
    .locator('.project-card')
    .filter({ hasText: 'Work' })
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(nameField(page)).toHaveValue('Work');
}

async function submitDesktopMove(page: Page, source: Project) {
  await item(page, source.documents[0].pages[0].id).press('Shift+F10');
  await page
    .getByRole('menuitem', { name: 'Move to another project…' })
    .press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
}

async function editAfterRejection(page: Page, failure: Failure) {
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText(
    failure === 'storage'
      ? 'Local storage or file access failed'
      : failure === 'partial'
        ? 'could not confirm the move'
        : 'changed elsewhere',
  );
  await dialog.press('Escape');
  await expect(nameField(page)).toHaveValue('Work');
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  return page.getByRole('textbox', { name: 'Page code' });
}

test('a blocked desktop document move identifies the affected page before native writes', async ({
  page,
}) => {
  const initial = makeProject('Work');
  const source = applyWorkbook(
    initial,
    { type: 'newPage', title: 'Switches', documentId: initial.documents[0].id },
    randomUUID,
    now,
  );
  const doc = source.documents[0];
  doc.title = 'Wiring';
  let nativeMoves = 0;
  await openDesktopSource(page, source, 'storage', async () => {
    nativeMoves++;
  });
  const editor = page.getByRole('tab', { name: 'Editor', exact: true });
  await editor.click();
  const text = '{"title":"Switches"';
  await page.getByRole('textbox', { name: 'Page code' }).fill(text);
  await savedDraft(page, text);
  await reopen(page, 'Work');
  await page.context().setOffline(true);
  await item(page, doc.pages[0].id).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await item(page, doc.id).press('Shift+F10');
  await page
    .getByRole('menuitem', { name: 'Move to another project…' })
    .press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Work › Wiring › Switches',
  );
  expect(nativeMoves).toBe(0);
  await dialog.press('Escape');
  await item(page, doc.pages[1].id).click();
  await expect(page.locator('.notification.error')).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await editor.click();
  await expect(
    page
      .getByRole('group', { name: 'Unsaved editor draft' })
      .getByRole('textbox'),
  ).toHaveValue(text);
});

test('a rejected desktop move keeps draft recovery available in the original window', async ({
  page,
}) => {
  const source = makeProject('Work');
  await openDesktopSource(page, source, 'storage');
  await page.context().setOffline(true);
  await submitDesktopMove(page, source);
  const code = await editAfterRejection(page, 'storage');
  const text = '{"title":"Continue after a read-only target"';
  await code.fill(text);
  await savedDraft(page, text);
  await page.context().setOffline(false);
  await reopen(page, 'Work');
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  const panel = page.getByRole('group', { name: 'Unsaved editor draft' });
  await expect(panel.getByRole('textbox')).toHaveValue(text);
  await panel.getByRole('button', { name: 'Resume draft' }).click();
  await expect(code).toHaveValue(text);
});

for (const failure of ['conflict', 'partial'] as const) {
  test(
    'a desktop move with ' +
      failure +
      ' still protects the source from stale drafts',
    async ({ page }) => {
      const source = makeProject('Work');
      await openDesktopSource(page, source, failure);
      await page.context().setOffline(true);
      await submitDesktopMove(page, source);
      const code = await editAfterRejection(page, failure);
      const text = '{"title":"Keep this text available"';
      await code.fill(text);
      await expect(
        page.getByText(
          'Draft recovery is unavailable. Copy your text before leaving.',
        ),
      ).toBeVisible();
      await expect(code).toHaveValue(text);
    },
  );
}

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((ready) => {
    resolve = ready;
  });
  return { promise, resolve };
}

test('two overlapping rejected desktop moves release only their own draft protection', async ({
  page,
  context,
}) => {
  const source = makeProject('Work');
  const other = await context.newPage();
  const firstStarted = signal();
  const secondStarted = signal();
  const first = signal();
  const second = signal();
  await openDesktopSource(page, source, 'storage', () => {
    firstStarted.resolve();
    return first.promise;
  });
  await openDesktopSource(other, source, 'storage', () => {
    secondStarted.resolve();
    return second.promise;
  });
  await context.setOffline(true);
  await submitDesktopMove(page, source);
  await firstStarted.promise;
  await submitDesktopMove(other, source);
  await secondStarted.promise;
  first.resolve();
  const code = await editAfterRejection(page, 'storage');
  await code.fill('{"title":"Another move is pending"');
  await expect(
    page.getByText(
      'Draft recovery is unavailable. Copy your text before leaving.',
    ),
  ).toBeVisible();
  second.resolve();
  await editAfterRejection(other, 'storage');
  const revised = '{"title":"Both moves failed"';
  await code.fill(revised);
  await savedDraft(page, revised);
  await other.close();
});
