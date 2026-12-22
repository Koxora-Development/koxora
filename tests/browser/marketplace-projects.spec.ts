import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { exportProject, importProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';
import catalog from '../assets/marketplace/catalog.json' with { type: 'json' };

test.use({ serviceWorkers: 'block' });
const offer = catalog.items[0];
const original = readFileSync('tests/assets/marketplace/' + offer.file);
const preview = readFileSync('tests/assets/marketplace/' + offer.preview.file);

async function serve(context: BrowserContext) {
  const state = { bytes: original, downloads: 0 };
  await context.route('https://koxora.app/marketplace/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (file === 'studio-0.4.json')
      return route.fulfill({
        headers,
        json: {
          ...catalog,
          items: [
            {
              ...offer,
              bytes: state.bytes.length,
              sha256: createHash('sha256').update(state.bytes).digest('hex'),
            },
          ],
        },
      });
    if (file === offer.preview.file)
      return route.fulfill({ headers, body: preview });
    if (file !== offer.file) return route.abort();
    state.downloads++;
    return route.fulfill({ headers, body: state.bytes });
  });
  return state;
}

async function marketplace(page: Page) {
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await expect(page.locator('.market-tile')).toHaveCount(1);
}
const get = (page: Page) =>
  page.getByRole('button', { name: /Get template.*Office network/ });
const saved = (page: Page) =>
  page.getByRole('button', { name: /Saved.*Office network/ });
const confirm = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: 'Save template' });
const library = (page: Page) =>
  page.getByRole('button', { name: 'My templates', exact: true });

test('concurrent Marketplace confirmations save one copy and removing it enables another download', async ({
  context,
  page,
}) => {
  const server = await serve(context);
  const other = await context.newPage();
  await Promise.all([marketplace(page), marketplace(other)]);
  await Promise.all([get(page).click(), get(other).click()]);
  await expect(confirm(page)).toBeVisible();
  await expect(confirm(other)).toBeVisible();
  await Promise.all([confirm(page).click(), confirm(other).click()]);
  for (const tab of [page, other]) await expect(saved(tab)).toBeDisabled();
  expect(server.downloads).toBe(2);
  await library(page).click();
  const cards = page.locator('.template-local .template-card');
  await expect(cards).toHaveCount(1);
  await expect(
    page.locator('.template-local-heading [role=status]'),
  ).toHaveText('1 template');
  await cards.getByRole('button', { name: /Delete template/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete template' })
    .click();
  await expect(cards).toHaveCount(0);
  await expect(get(other)).toBeEnabled();
  await get(other).click();
  await confirm(other).click();
  await expect(cards).toHaveCount(1);
  await expect(saved(other)).toBeDisabled();
});

test('installed revisions survive reload and updates keep edited and same-title local templates', async ({
  context,
  page,
}) => {
  const server = await serve(context);
  await marketplace(page);
  const modified = await importProject(new Uint8Array(original));
  modified.documents[0].pages[0].title = 'My private page';
  await page.locator('.market-files input[type=file]').setInputFiles({
    name: offer.file,
    mimeType: 'application/zip',
    buffer: Buffer.from(await exportProject(modified)),
  });
  await confirm(page).click();
  await get(page).click();
  await confirm(page).click();
  await expect(saved(page)).toBeDisabled();
  await marketplace(page);
  await expect(saved(page)).toBeDisabled();
  expect(server.downloads).toBe(1);
  modified.documents[0].pages[0].title = 'Revised catalog page';
  server.bytes = Buffer.from(await exportProject(modified));
  await page.getByRole('button', { name: 'Refresh catalog' }).click();
  const update = page.getByRole('button', {
    name: /Get update.*Office network/,
  });
  await update.click();
  await expect(page.getByRole('dialog')).toContainText(
    'Your existing copies will be kept',
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' })
    .click();
  await expect(update).toBeEnabled();
  await update.click();
  await confirm(page).click();
  await expect(saved(page)).toBeDisabled();
  await library(page).click();
  await expect(page.locator('.template-local .template-card')).toHaveCount(3);
  await expect(
    page.locator('.template-local-heading [role=status]'),
  ).toHaveText('3 templates');
});
