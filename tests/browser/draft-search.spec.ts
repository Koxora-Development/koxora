import { expect, test, type Page } from '@playwright/test';
import { waitForOffline } from './drawio-helpers';
import { savedDraft } from './saved-draft';

const original = '{"campus":';
const panel = (page: Page) =>
  page.getByRole('group', { name: 'Unsaved editor draft' });
const button = (page: Page, name: string) =>
  panel(page).getByRole('button', { name, exact: true });

// Only touch this test's draft range. Keep the saved page and the original
// draft metadata so a later valid copy still passes the revision check.
function copies(
  page: Page,
  damaged = 0,
  latest?: string,
  damageOriginal = false,
) {
  return page.evaluate(
    ({ damaged, latest, damageOriginal }) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('koxora-projects', 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('projects', 'readwrite');
          db.close();
          tx.onabort = () => reject(tx.error);
          const store = tx.objectStore('projects');
          const range = IDBKeyRange.bound(['draft-v1'], ['draft-v1', []]);
          const request = store.openKeyCursor(range);
          request.onsuccess = () => {
            const key = request.result!.key as string[];
            const prefix = key.slice(0, 3);
            if (damageOriginal) store.put('{', key);
            for (let i = 0; i < damaged; i++)
              store.add('{', [...prefix, '2100-01-01T00:00:00.000Z/' + i]);
            if (latest)
              store.add(latest, [...prefix, '2200-01-01T00:00:00.000Z/1']);
            const result = store.getAll(range);
            tx.oncomplete = () => resolve(result.result);
          };
        };
      }),
    { damaged, latest, damageOriginal },
  );
}

async function reopen(page: Page) {
  await page.context().setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Page code', exact: true })
    .fill(original);
  await savedDraft(page, original);
});

test('only an explicit continuation reads the next eight damaged drafts offline', async ({
  page,
}) => {
  const before = await copies(page, 16);
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    let reads = 0;
    IDBObjectStore.prototype.get = function (key) {
      if (Array.isArray(key) && key[0] === 'draft-v1')
        document.documentElement.dataset.draftReads = String(++reads);
      return get.call(this, key);
    };
  });
  await reopen(page);
  const next = button(page, 'Continue search');
  await expect(next).toBeEnabled();
  await expect(
    panel(page).getByRole('button', { name: /Resume|Discard/ }),
  ).toHaveCount(0);
  const canvas = page.locator('.interactive-canvas');
  const camera = await canvas.getAttribute('data-camera');
  await canvas.dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
  await expect(canvas).not.toHaveAttribute('data-camera', camera!);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await expect(page.locator('html')).toHaveAttribute('data-draft-reads', '8');
  await next.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-draft-reads', '16');
  await expect(next).toBeEnabled();
  await next.press('Enter');
  await expect(panel(page).getByRole('textbox')).toHaveValue(original);
  await expect(button(page, 'Resume draft')).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('data-draft-reads', '17');
  expect(await copies(page)).toEqual(before);
});

test('exhausting damaged copies allows a fresh check after another writer adds a draft', async ({
  page,
}) => {
  const [valid] = await copies(page);
  const broken = await copies(page, 7, undefined, true);
  await reopen(page);
  await expect(panel(page)).toContainText('No readable drafts found');
  await expect(button(page, 'Continue search')).toHaveCount(0);
  const code = page.getByRole('textbox', { name: 'Page code', exact: true });
  const saved = await code.inputValue();
  expect(await copies(page)).toEqual(broken);
  await copies(page, 0, valid);
  await button(page, 'Check again').press('Enter');
  await expect(panel(page).getByRole('textbox')).toHaveValue(original);
  await expect(code).toHaveValue(saved);
  expect(await copies(page)).toEqual([...broken, valid]);
});

test('continue from the selected draft across a damaged range without losing either neighbour', async ({
  page,
}) => {
  const [valid] = await copies(page);
  const latest = '{"newer":';
  const before = await copies(
    page,
    8,
    JSON.stringify({ ...JSON.parse(valid), text: latest }),
  );
  await reopen(page);
  const preview = panel(page).getByRole('textbox');
  await expect(preview).toHaveValue(latest);
  await button(page, 'Older draft').press('Enter');
  await expect(button(page, 'Continue search')).toBeFocused();
  await button(page, 'Continue search').press('Enter');
  await expect(preview).toHaveValue(original);
  await expect(preview).toBeFocused();
  await expect(panel(page)).toContainText('Draft 2 of 2');
  await button(page, 'Newer draft').press('Enter');
  await expect(preview).toHaveValue(latest);
  expect(await copies(page)).toEqual(before);
});
