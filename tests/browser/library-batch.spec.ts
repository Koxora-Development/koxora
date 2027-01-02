import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createProject, exportProject } from '../../packages/project/src/index';
import { applyWorkbook } from '../../packages/editor-core/src/index';
const now = '2026-12-22T14:00:00.000Z';
const make = (name: string) => createProject(name, randomUUID, now);
async function setup(page: Page, extra: ReturnType<typeof make>[] = []) {
  await page.setViewportSize({ width: 1400, height: 950 });
  await page.goto('/');
  const first = make('Archive');
  const project = make('Source');
  project.documents[0].title = 'Plan';
  project.documents[0].pages[0].title = 'Overview';
  const second = applyWorkbook(
    project,
    { type: 'newPage', documentId: project.documents[0].id, title: 'Details' },
    randomUUID,
    now,
  );
  for (const p of [first, ...extra, second]) {
    await page
      .getByRole('button', { name: 'Import .koxora', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByLabel('Import .koxora', { exact: true })
      .setInputFiles({
        name: 'project.koxora',
        mimeType: 'application/zip',
        buffer: Buffer.from(await exportProject(p)),
      });
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
    await expect(
      page.getByRole('textbox', { name: 'Project name', exact: true }),
    ).toHaveValue(p.manifest.title);
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
  }
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  return { first, second };
}
test('offline navigator duplicates a document, renames two pages together and pastes them into another project', async ({
  page,
  context,
}, testInfo) => {
  const { first, second } = await setup(page);
  await context.setOffline(true);
  const tree = page.getByRole('tree');
  const doc = tree.getByRole('treeitem', { name: 'Plan', exact: true });
  await doc.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
  await expect(
    tree.getByRole('treeitem', { name: 'Plan (copy)', exact: true }),
  ).toBeVisible();
  await doc.press('Control+z');
  await expect(
    tree.getByRole('treeitem', { name: 'Plan (copy)', exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const a = tree.getByRole('treeitem', { name: 'Overview', exact: true }),
    b = tree.getByRole('treeitem', { name: 'Details', exact: true });
  await a.click({ modifiers: ['Control'] });
  await b.click({ modifiers: ['Shift'] });
  await expect(page.locator('.studio-navigator .batch-actions')).toContainText(
    '2 selected',
  );
  await expect(b).toHaveClass(/active/);
  const button = (name: string) =>
    page
      .locator('.studio-navigator .batch-actions')
      .getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({
      path: testInfo.outputPath('library-selection.png'),
    });
  await button('Rename').click();
  await dialog.getByLabel('Name prefix').fill('Review ');
  await expect(dialog).toContainText('Review Overview');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    tree.getByRole('treeitem', { name: 'Review Details' }),
  ).toBeVisible();
  await doc.press('Control+z');
  await expect(a).toBeVisible();
  // Undo schedules a save. Use the restored revision for the cross-project copy.
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await a.press('Shift+ArrowDown');
  await button('Copy').click();
  await button('Paste').click();
  await dialog
    .getByLabel('Destination project')
    .selectOption(first.manifest.projectId);
  await dialog.getByLabel('Position').selectOption('0');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: testInfo.outputPath('library-paste.png') });
  await dialog.getByRole('button', { name: 'Paste', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('textbox', { name: 'Project name', exact: true }),
  ).toHaveValue('Source');
  await expect(tree.locator('[data-page-id]')).toHaveCount(2);
  await tree
    .locator('[data-tree-id="' + first.manifest.projectId + '"]')
    .click();
  const pages = tree.locator('[data-page-id]');
  await expect(pages).toHaveCount(3);
  await expect(pages.first()).toHaveText('Overview');
  await expect(pages.nth(1)).toHaveText('Details');
  expect(await pages.first().getAttribute('data-page-id')).not.toBe(
    second.documents[0].pages[0].id,
  );
});

test('paste recovers when the user replaces a deleted destination in the same review', async ({
  page,
  context,
}) => {
  const replacement = make('Replacement');
  const { first } = await setup(page, [replacement]);
  const tree = page.getByRole('tree');
  const row = tree.getByRole('treeitem', { name: 'Overview', exact: true });
  await row.press('Control+c');
  await row.press('Control+v');
  const dialog = page.getByRole('dialog', { name: 'Paste' });
  const submit = dialog.getByRole('button', { name: 'Paste', exact: true });
  await expect(submit).toBeEnabled();

  const other = await context.newPage();
  await other.setViewportSize({ width: 1400, height: 950 });
  await other.goto('/');
  const archive = other
    .locator('.start-project-row')
    .filter({ hasText: 'Archive' });
  await archive.getByRole('checkbox').click();
  await other
    .locator('.studio-start .batch-actions')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await other
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(archive).toHaveCount(0);
  await other.close();

  const destination = dialog.getByLabel('Destination project');
  await destination.selectOption(first.manifest.projectId);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(submit).toBeDisabled();
  await destination.selectOption(replacement.manifest.projectId);
  await expect(submit).toBeEnabled();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await tree
    .locator('[data-tree-id="' + replacement.manifest.projectId + '"]')
    .click();
  await expect(tree.locator('[data-page-id]')).toHaveCount(2);
  await expect(tree.locator('[data-page-id]').last()).toHaveText('Overview');
});

test('bulk deletion and Empty Trash retain projects restored by another tab while awaiting confirmation', async ({
  page,
  context,
}) => {
  await setup(page);
  await page.reload();
  const list = page.locator('.start-project-list');
  await expect(list.locator('.start-project-row')).toHaveCount(2);
  await list.getByRole('checkbox').first().click();
  await list.getByRole('checkbox').last().click();
  await page
    .locator('.studio-start .batch-actions')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(page.locator('.navigator-trash-entry')).toHaveCount(2);
  await page.locator('.project-trash summary').click();
  const empty = page.locator('.empty-trash');
  await empty.click();
  const dialog = page.getByRole('dialog', { name: 'Empty Trash' });
  await expect(dialog).toContainText('2 projects');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await empty.click();
  await expect(dialog).toBeVisible();
  const other = await context.newPage();
  await other.setViewportSize({ width: 1400, height: 950 });
  await other.goto('/');
  await other.locator('.project-trash summary').click();
  await other.getByRole('button', { name: 'Restore project: Archive' }).click();
  await expect(other.locator('.start-project-row')).toHaveCount(1);
  await dialog
    .getByRole('button', { name: 'Permanently delete', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.navigator-trash-entry')).toHaveCount(0);
  await expect(page.locator('.start-project-row')).toHaveCount(1);
  await expect(page.locator('.start-project-row')).toContainText('Archive');
  await expect(
    page.locator('span').filter({ hasText: 'Skipped or unconfirmed: 1.' }),
  ).toBeVisible();
});

test('batch review remains reachable with a narrow viewport and 200% interface scale', async ({
  page,
}, testInfo) => {
  await setup(page);
  await page.evaluate(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', theme: 'dark', guiScale: 200 }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 680 });
  await page.reload();
  const list = page.locator('.start-project-list');
  const boxes = list.getByRole('checkbox');
  await expect(boxes).toHaveCount(2);
  for (const box of [boxes.first(), boxes.last()]) {
    if (testInfo.project.use.hasTouch) await box.tap();
    else await box.click();
  }
  const toolbar = page.locator('.studio-start .batch-actions');
  await expect(toolbar).toContainText('2 selected');
  await toolbar.getByRole('button', { name: 'Rename', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename', exact: true });
  await dialog.getByLabel('Name suffix').fill(' – 2027');
  await expect(dialog).toContainText('Archive – 2027');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  for (const name of ['Source', 'Archive']) {
    await expect(
      list.getByRole('heading', { name, exact: true }),
    ).toBeVisible();
  }
  await toolbar.getByRole('button', { name: 'Clear selection' }).click();
  await expect(toolbar).toHaveCount(0);
});

test('batch rename opens during autosave and submits against the saved revision', async ({
  page,
}) => {
  await setup(page);
  const tree = page.getByRole('tree');
  const overview = tree.getByRole('treeitem', {
    name: 'Overview',
    exact: true,
  });
  const details = tree.getByRole('treeitem', { name: 'Details', exact: true });
  await overview.click({ modifiers: ['Control'] });
  await details.click({ modifiers: ['Shift'] });
  const rename = page
    .locator('.studio-navigator .batch-actions')
    .getByRole('button', { name: 'Rename', exact: true });
  await expect(rename).toBeEnabled();

  // Activate the button in the precise render where the background save
  // used to disable it between pointer down and click.
  const title = page.getByRole('textbox', {
    name: 'Project name',
    exact: true,
  });
  await title.fill('Library');
  await rename.evaluate((button) => {
    const tree = document.querySelector('[role="tree"]')!;
    const observer = new MutationObserver(() => {
      if (tree.getAttribute('aria-busy') !== 'true') return;
      observer.disconnect();
      (button as HTMLButtonElement).click();
    });
    observer.observe(tree, {
      attributes: true,
      attributeFilter: ['aria-busy'],
    });
  });
  await title.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Name prefix')).toBeVisible();
  await dialog.getByLabel('Name prefix').fill('Review ');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    tree.getByRole('treeitem', { name: 'Review Overview', exact: true }),
  ).toBeVisible();
  await expect(title).toHaveValue('Library');
});
