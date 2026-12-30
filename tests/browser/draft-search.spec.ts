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
  {
    damaged = 0,
    latest,
    replace,
  }: {
    damaged?: number;
    latest?: string;
    replace?: string | number;
  } = {},
) {
  return page.evaluate(
    ({ damaged, latest, replace }) =>
      new Promise<(string | number)[]>((resolve, reject) => {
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
            if (replace !== undefined) store.put(replace, key);
            for (let i = 0; i < damaged; i++)
              store.add('{', [...prefix, '2100-01-01T00:00:00.000Z/' + i]);
            if (latest)
              store.add(latest, [...prefix, '2200-01-01T00:00:00.000Z/1']);
            const result = store.getAll(range);
            tx.oncomplete = () => resolve(result.result);
          };
        };
      }),
    { damaged, latest, replace },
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
  const before = await copies(page, { damaged: 16 });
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
  await expect(button(page, 'Review unreadable copy')).toHaveCount(0);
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
  await expect(button(page, 'Review unreadable copy')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-draft-reads', '17');
  expect(await copies(page)).toEqual(before);
});

test('exhausting damaged copies allows a fresh check after another writer adds a draft', async ({
  page,
}) => {
  const [valid] = await copies(page);
  const broken = await copies(page, { damaged: 7, replace: '{' });
  await reopen(page);
  await expect(panel(page)).toContainText('No readable drafts found');
  await expect(button(page, 'Continue search')).toHaveCount(0);
  const code = page.getByRole('textbox', { name: 'Page code', exact: true });
  const saved = await code.inputValue();
  expect(await copies(page)).toEqual(broken);
  await copies(page, { latest: String(valid) });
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
  const before = await copies(page, {
    damaged: 8,
    latest: JSON.stringify({ ...JSON.parse(String(valid)), text: latest }),
  });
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

test('review raw text offline and remove only the confirmed copy', async ({
  page,
}) => {
  const raw = '  Köln 🛰️\n</textarea><img id="draft-markup" src="missing">\n';
  const before = await copies(page, { replace: '{', latest: raw });
  await reopen(page);
  const code = page.getByRole('textbox', { name: 'Page code', exact: true });
  const saved = await code.inputValue();
  const review = button(page, 'Review unreadable copy');
  await review.press('Enter');
  const preview = panel(page).getByRole('textbox', { name: 'Stored text' });
  await expect(preview).toHaveValue(raw);
  await expect(preview).toBeFocused();
  await expect(preview).not.toBeEditable();
  await expect(page.locator('#draft-markup')).toHaveCount(0);
  await expect(button(page, 'Resume draft')).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          document.documentElement.dataset.copied = value;
        },
      },
    });
  });
  await button(page, 'Copy stored text').press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-copied', raw);
  await expect(panel(page)).toContainText('Draft text copied.');
  await button(page, 'Cancel').press('Enter');
  await expect(preview).toHaveCount(0);
  await review.press('Enter');
  const remove = button(page, 'Remove this copy');
  const confirm = button(page, 'Remove permanently');
  await expect(confirm).toHaveCount(0);
  await remove.press('Enter');
  await expect(confirm).toBeVisible();
  await expect(button(page, 'Cancel')).toBeFocused();
  await button(page, 'Cancel').press('Enter');
  await expect(confirm).toHaveCount(0);
  expect(await copies(page)).toEqual(before);
  await remove.press('Enter');
  await confirm.press('Enter');
  await expect(review).toBeVisible();
  await expect(button(page, 'Check again')).toBeFocused();
  expect(await copies(page)).toEqual(['{']);
  await review.press('Enter');
  await expect(preview).toHaveValue('{');
  await expect(code).toHaveValue(saved);
});

test('a closed preview cannot reveal a copy removed in a second offline tab', async ({
  page,
  context,
}) => {
  await copies(page, { replace: 'private text' });
  await reopen(page);
  const review = button(page, 'Review unreadable copy');
  await review.press('Enter');
  await expect(panel(page).getByRole('textbox')).toHaveValue('private text');
  await page.keyboard.press('Escape');
  await expect(review).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await other
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  // The second tab uses the device viewport and may start with a collapsed inspector.
  await expect(other.locator('.interactive-canvas')).toBeVisible();
  const editor = other.getByRole('tab', { name: 'Editor', exact: true });
  if (!(await editor.isVisible()))
    await other.getByRole('button', { name: 'Inspector', exact: true }).click();
  await editor.click();
  await button(other, 'Review unreadable copy').press('Enter');
  await button(other, 'Remove this copy').press('Enter');
  await button(other, 'Remove permanently').press('Enter');
  await expect(panel(other)).toHaveCount(0);
  await expect(
    other.getByRole('textbox', { name: 'Page code', exact: true }),
  ).toBeFocused();
  await other.close();
  await review.press('Enter');
  await expect(panel(page)).toHaveCount(0);
  await expect(
    page.getByRole('textbox', { name: 'Page code', exact: true }),
  ).toBeFocused();
});

test('focus stays on Check again when another writer leaves only a protected record', async ({
  page,
}) => {
  await copies(page, { replace: 'old text' });
  await reopen(page);
  const review = button(page, 'Review unreadable copy');
  await expect(review).toBeVisible();
  await copies(page, { replace: 42 });
  await review.press('Enter');
  await expect(review).toHaveCount(0);
  await expect(panel(page).getByRole('textbox')).toHaveCount(0);
  await expect(button(page, 'Check again')).toBeFocused();
  expect(await copies(page)).toEqual([42]);
});

test('confirmation cannot delete another window’s replacement at the same key', async ({
  page,
  context,
}) => {
  const [valid] = await copies(page);
  await copies(page, { replace: '{' });
  await reopen(page);
  await button(page, 'Review unreadable copy').click();
  await button(page, 'Remove this copy').click();
  const other = await context.newPage();
  await other.goto('/');
  await copies(other, { replace: valid });
  await other.close();
  await button(page, 'Remove permanently').click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Nothing was discarded.' }),
  ).toBeVisible();
  expect(await copies(page)).toEqual([valid]);
  await expect(panel(page).getByRole('textbox')).toHaveValue(original);
});

for (const kind of ['non-text', 'oversized']) {
  test(`keep ${kind} records without offering removal`, async ({ page }) => {
    // The limit counts UTF-8 bytes, not JavaScript code units.
    const value = kind === 'non-text' ? 42 : 'é'.repeat(1024 * 1024 + 1);
    await copies(page, { replace: value });
    await reopen(page);
    await expect(panel(page)).toContainText('No readable drafts found');
    await expect(button(page, 'Review unreadable copy')).toHaveCount(0);
    await expect(button(page, 'Remove this copy')).toHaveCount(0);
    await expect(button(page, 'Remove permanently')).toHaveCount(0);
    expect(await copies(page)).toEqual([value]);
  });
}
