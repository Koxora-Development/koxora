import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  importProject,
  DEFAULT_LIMITS,
} from '../../packages/project/src/index';
import { readZip, writeZip } from '../../packages/project/src/zip';
const golden = readFileSync('packages/project/fixtures/complete-v1.koxora');
async function importInput(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Import .koxora' });
  if (!(await dialog.isVisible()))
    await page
      .getByRole('button', { name: 'Import .koxora', exact: true })
      .click();
  return dialog.getByLabel('Import .koxora', { exact: true });
}
async function saved(page: import('@playwright/test').Page) {
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
}
test('create, rename, reopen offline, export, import and recover', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saved(page);
  await page
    .getByRole('textbox', { name: 'Project name' })
    .fill('Portable 世界');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await saved(page);
  const downloadPromise = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Export .koxora', exact: true })
    .click();
  const download = await downloadPromise;
  const path = await download.path();
  const data = await importProject(new Uint8Array(readFileSync(path!)));
  expect(data.manifest.title).toBe('Portable 世界');
  await saved(page);
  await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          { once: true },
        ),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Portable 世界',
  );
  await (await importInput(page)).setInputFiles(path!);
  await expect(page.getByRole('alert')).toContainText('already exists');
  await page.getByLabel('Import as a new project').check();
  await (await importInput(page)).setInputFiles(path!);
  await saved(page);
  if (!(await page.locator('.project-sidebar').isVisible()))
    await page
      .getByRole('button', { name: 'Project navigator', exact: true })
      .click();
  await page
    .getByRole('button', { name: 'Local projects', exact: false })
    .click();
  await expect(
    page.getByRole('button', { name: 'Open project', exact: true }),
  ).toHaveCount(2);
  await page
    .locator('.project-card.active')
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: 'Project name' })
    .fill('Renamed copy');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await saved(page);
  if (
    !(await page
      .getByRole('complementary', { name: 'Properties', exact: true })
      .isVisible())
  )
    await page.getByRole('button', { name: 'Properties', exact: true }).click();
  await page.getByText('Project details', { exact: true }).click();
  await page.getByRole('button', { name: 'Recover previous save' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Continue' })
    .click();
  await saved(page);
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Portable 世界',
  );
});
test('invalid files, versions and duplicate keys leave the active project unchanged', async ({
  page,
}) => {
  await page.goto('/');
  await (
    await importInput(page)
  ).setInputFiles({
    name: 'fixture.koxora',
    mimeType: 'application/zip',
    buffer: golden,
  });
  await saved(page);
  const files = await readZip(new Uint8Array(golden), DEFAULT_LIMITS);
  const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
  manifest.schemaVersion = '2.0.0';
  files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest));
  const unsupported = writeZip(files, DEFAULT_LIMITS);
  files['manifest.json'] = new TextEncoder().encode(
    '{"format":"wrong","format":"koxora-project"}',
  );
  for (const bytes of [
    Buffer.from('{'),
    unsupported,
    writeZip(files, DEFAULT_LIMITS),
  ]) {
    await (
      await importInput(page)
    ).setInputFiles({
      name: 'invalid.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(bytes),
    });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('.office-document-name input')).toHaveValue(
      'Überblick 世界 مرحبا',
    );
  }
});
test('a quota failure keeps unsaved changes exportable and the stored version intact', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saved(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Quota full', 'QuotaExceededError');
    };
  });
  await page
    .getByRole('textbox', { name: 'Project name' })
    .fill('Keep my changes');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Local storage');
  await expect(
    page.getByText('Unsaved changes', { exact: true }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Export .koxora', exact: true })
    .click();
  expect(
    (
      await importProject(
        new Uint8Array(readFileSync((await (await downloadPromise).path())!)),
      )
    ).manifest.title,
  ).toBe('Keep my changes');
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Untitled project',
  );
});
test('two tabs cannot silently overwrite each other', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saved(page);
  const other = await context.newPage();
  await other.goto('/');
  await other
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(
    other.getByRole('textbox', { name: 'Project name' }),
  ).toHaveValue('Untitled project');
  await page
    .getByRole('textbox', { name: 'Project name' })
    .fill('First writer');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await saved(page);
  await other
    .getByRole('textbox', { name: 'Project name' })
    .fill('Stale writer');
  await other.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(other.getByRole('alert')).toContainText('changed elsewhere');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'First writer',
  );
});
test('German project controls preserve content and recover an invalid head', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await saved(page);
  await page.getByRole('textbox', { name: 'Project name' }).fill('Recovery');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await saved(page);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('koxora-projects', 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = reject;
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      const store = tx.objectStore('projects');
      const r = store.openCursor();
      r.onsuccess = () => {
        const cursor = r.result!;
        const data = JSON.parse(cursor.value);
        data.current = '{';
        cursor.update(JSON.stringify(data));
      };
      tx.oncomplete = () => resolve();
      tx.onerror = reject;
    });
    db.close();
  });
  await page.reload();
  await expect(
    page.getByRole('heading', {
      name: 'Unreadable project — try recovery',
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Schließen', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Vorherigen Speicherstand wiederherstellen' })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Fortfahren' })
    .click();
  await expect(
    page.getByText('Auf diesem Gerät gespeichert', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Projektname' })).toHaveValue(
    'Untitled project',
  );
});
test('blocked project storage keeps edits exportable and replacement requires explicit confirmation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new Error('Storage blocked');
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Project name' })
    .fill('Session only');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Local storage');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' })
    .click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Session only',
  );
  const downloadPromise = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Export .koxora', exact: true })
    .click();
  expect(
    (
      await importProject(
        new Uint8Array(readFileSync((await (await downloadPromise).path())!)),
      )
    ).manifest.title,
  ).toBe('Session only');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Continue' })
    .click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Untitled project',
  );
});
test('compressed multi-document import retains all binary and optional data on export', async ({
  page,
}) => {
  await page.goto('/');
  await (
    await importInput(page)
  ).setInputFiles('packages/project/fixtures/complete-v1-deflated.koxora');
  await saved(page);
  const downloadPromise = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Export .koxora', exact: true })
    .click();
  const path = await (await downloadPromise).path();
  expect(readFileSync(path!)).toEqual(golden);
});
