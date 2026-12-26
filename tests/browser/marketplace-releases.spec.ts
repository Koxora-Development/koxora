import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { exportProject, importProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';
import { marketButton } from './marketplace-local';
import catalog from '../assets/marketplace/catalog.json' with { type: 'json' };

test.use({ serviceWorkers: 'block' });

async function serve(context: BrowserContext) {
  const state = { version: 1, offline: false, broken: false };
  const original = catalog.items[0];
  const bytes = readFileSync('tests/assets/marketplace/' + original.file);
  const revised = await importProject(bytes);
  revised.documents[0].pages[0].title = 'Revised hall';
  const v2 = Buffer.from(await exportProject(revised));
  const files = new Map<string, Buffer>([
    [
      original.preview.file,
      readFileSync('tests/assets/marketplace/' + original.preview.file),
    ],
  ]);
  function asset(file: string, data: Buffer) {
    files.set(file, data);
    return {
      file,
      bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  }
  function feed() {
    const n = state.version;
    const release = {
      revision: n,
      minimumStudio: '0.5.0',
      changes: 'Campus revision ' + n,
      license: 'MIT',
      credits: 'Example',
    };
    const palette = {
      version: 1,
      name: 'Harbor',
      accent: '#006acc',
      surface: '#76d2fc',
      brightness: 45 + n,
      contrast: 50,
    };
    const theme = {
      kind: 'appearance',
      publisher: 'koxora',
      id: 'office',
      preview: palette,
      release,
      ...asset(
        'harbor-' + n + '.appearance.json',
        Buffer.from(JSON.stringify(palette)),
      ),
    };
    const pack = {
      version: 1,
      namespace: 'studio',
      locale: 'en-CA',
      label: 'Canadian',
      direction: 'ltr',
      messages: { 'project.create': 'Create ' + n },
    };
    const text = Buffer.from(JSON.stringify(pack, null, 2) + '\n');
    const filler = Array.from({ length: 191 }, (_, i) => ({
      ...theme,
      id: 'a-' + i,
      preview: { ...palette, name: 'Design ' + i },
      ...asset(
        'a-' + i + '.appearance.json',
        Buffer.from(JSON.stringify({ ...palette, name: 'Design ' + i })),
      ),
    }));
    return {
      schema: 2,
      sourceRevision: 'c'.repeat(40),
      publishers: catalog.publishers,
      items: [
        ...filler,
        {
          ...original,
          ...asset('office-' + n + '.template.koxora', n === 1 ? bytes : v2),
          release,
        },
        theme,
        {
          kind: 'language',
          locale: 'en-CA',
          publisher: 'koxora',
          id: 'en-ca',
          count: 1,
          label: pack.label,
          preview: pack.messages['project.create'],
          release,
          ...asset('canadian-' + n + '.json', text),
        },
      ],
    };
  }
  await context.route('https://koxora.app/marketplace/**', async (route) => {
    const file = route.request().url().split('/').pop()!;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    expect(route.request().method()).toBe('GET');
    expect(route.request().postData()).toBeNull();
    if (state.offline) return route.abort();
    if (file === 'studio-0.5.json')
      return route.fulfill({ headers, json: feed() });
    const body = files.get(file);
    if (!body) throw Error('Unexpected request ' + file);
    return route.fulfill({
      headers,
      body: state.broken ? body.subarray(1) : body,
    });
  });
  return state;
}
async function open(page: Page) {
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
}
const action = (p: Page, label: string) =>
  p.getByRole('dialog').getByRole('button', { name: label, exact: true });
const find = (p: Page, text: string) =>
  p.getByRole('searchbox', { name: 'Search Marketplace' }).fill(text);
const installed = (p: Page) => marketButton(p, 'Installed').click();
const refresh = (p: Page) =>
  p.getByRole('button', { name: 'Refresh catalog' }).click();

test('194 offers support keyboard search, favorites and deliberate updates across kinds sharing a slug', async ({
  page,
  context,
}) => {
  const state = await serve(context);
  await open(page);
  await find(page, 'Harbor');
  await marketButton(page, 'Add Harbor to favorites').press('Enter');
  await marketButton(page, 'Apply palette · Harbor').click();
  await action(page, 'Apply palette').click();
  await find(page, 'Office network');
  await marketButton(page, 'Get template · Office network').click();
  await action(page, 'Save template').click();
  await find(page, '');
  await installed(page);
  await expect(page.locator('.market-tile')).toHaveCount(2);
  await marketButton(page, 'Favorites').click();
  await expect(page.locator('.market-tile')).toHaveCount(1);
  await marketButton(page, 'All').click();
  state.version = 2;
  await refresh(page);
  const update = marketButton(page, 'Get update');
  await expect(update).toHaveCount(2);
  await marketButton(page, 'Discover').click();
  await find(page, 'Harbor');
  await expect(page.locator('.market-tile')).toHaveCount(0);
  await installed(page);
  await find(page, 'Harbor');
  await expect(page.locator('.market-update')).toContainText('Studio ≥ 0.5.0');
  await update.click();
  await action(page, 'Cancel').click();
  await expect(update).toBeVisible();
  await update.click();
  await action(page, 'Install').click();
  await expect(page.locator('.market-tile')).toHaveCount(2);
  const current = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('koxora.preferences.v1')!),
  );
  expect(current.marketplacePalette.brightness).toBe(46);
  expect(current.installedThemes).toHaveLength(2);
  await find(page, 'Office');
  await update.click();
  await action(page, 'Save template').click();
  await expect(page.locator('.template-card')).toHaveCount(2);
  await expect(update).toHaveCount(0);
  state.version = 1;
  await refresh(page);
  await expect(update).toHaveCount(0);
});
test('language update rejects a truncated download and stale confirmations and restores offline', async ({
  page,
  context,
}) => {
  const state = await serve(context);
  await open(page);
  await find(page, 'Canadian');
  await marketButton(page, 'Install · Canadian').click();
  await action(page, 'Install').click();
  await installed(page);
  await expect(page.locator('.market-sample')).toContainText('Create 1');
  state.version = 2;
  await refresh(page);
  const update = marketButton(page, 'Get update');
  await expect(update).toBeVisible();
  state.broken = true;
  await update.click();
  await expect(
    page.getByText('Could not download or verify the file.', { exact: false }),
  ).toBeVisible();
  await expect(page.locator('.market-sample')).toContainText('Create 1');
  state.broken = false;
  const other = await context.newPage();
  await open(other);
  await installed(other);
  await marketButton(other, 'Get update').click();
  await update.click();
  await action(page, 'Install').click();
  await expect(page.locator('.market-sample')).toContainText('Create 2');
  await action(other, 'Install').click();
  await expect(
    other.getByText('Languages changed in another window.', { exact: false }),
  ).toBeVisible();
  await other.close();
  state.offline = true;
  await open(page);
  await installed(page);
  await marketButton(page, 'Restore previous version · 1').click();
  await action(page, 'Restore previous version').click();
  await expect(page.locator('.market-sample')).toContainText('Create 1');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA');
});
