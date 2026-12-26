import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';
import {
  expectAllInstalled,
  expectEmptyLibrary,
  marketButton,
} from './marketplace-local';

// Keep the simulated catalog requests visible to Playwright in WebKit.
test.use({ serviceWorkers: 'block' });

const original = {
  version: 1,
  name: 'Frost',
  surface: '#76d2fc',
  accent: '#006acc',
  brightness: 50,
  contrast: 50,
};
const detailed = {
  ...original,
  radius: 0,
  light: { surface: '#fbfdff', canvas: '#f5f8fc', grid: '#3a5772' },
  dark: { surface: '#111820', canvas: '#161d35', grid: '#b3baff' },
};

function descriptor(file: string, preview: object) {
  const body = JSON.stringify(preview);
  return {
    file,
    preview,
    bytes: Buffer.byteLength(body),
    sha256: createHash('sha256').update(body).digest('hex'),
  };
}

async function serveFrost(page: Page) {
  const catalog = {
    schema: 1,
    publishers: [{ id: 'artist', name: 'Example', status: 'community' }],
    items: [
      {
        publisher: 'artist',
        kind: 'appearance',
        id: 'frost',
        ...descriptor('frost-1.appearance.json', original),
        enhanced: descriptor('frost-2.appearance.json', detailed),
      },
    ],
  };
  const requests: string[] = [];
  await page.route('https://koxora.app/marketplace/**', (route) => {
    if (route.request().url().endsWith('/studio-0.5.json'))
      return route.fulfill({
        status: 404,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    requests.push(file);
    if (file !== 'studio-0.4.json' && file !== 'frost-2.appearance.json')
      return route.abort();
    return route.fulfill({
      json: file === 'studio-0.4.json' ? catalog : detailed,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  return requests;
}

test('a favorite installed design stays in Installed after losing the catalog and can be unstarred offline', async ({
  page,
}) => {
  await serveFrost(page);
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await marketButton(page, 'Add Frost to favorites').click();
  await marketButton(page, 'Apply palette · Frost').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expectAllInstalled(page);

  await page.route('https://koxora.app/marketplace/**', (route) =>
    route.abort(),
  );
  await page.reload();
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await expect(page.locator('.market-status [role=alert]')).toBeVisible();
  const favorites = marketButton(page, 'Favorites');
  await favorites.click();
  await expect(marketButton(page, 'Discover')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.market-missing')).toHaveCount(0);
  await marketButton(page, 'Installed').click();
  await expect(favorites).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.market-tile')).toHaveCount(1);
  await expect(marketButton(page, 'Active · Frost')).toBeDisabled();
  const star = marketButton(page, 'Remove Frost from favorites');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await star.press('Enter');
  await expectEmptyLibrary(page);
  await expect(favorites).toBeFocused();

  await marketButton(page, 'All').click();
  await expect(marketButton(page, 'Active · Frost')).toBeDisabled();
  await marketButton(page, 'Remove · Frost').click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expectEmptyLibrary(page);
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
});

test('Marketplace verifies the enhanced design and restores both modes after confirmation', async ({
  page,
}) => {
  const requests = await serveFrost(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await expect(page.locator('.market-style')).toHaveCSS(
    'background-color',
    'rgb(251, 253, 255)',
  );
  expect(requests).toEqual(['studio-0.4.json']);
  await page.getByRole('button', { name: /Apply palette.*Frost/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Frost');
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(page.locator('body')).toHaveCSS(
    '--design-canvas',
    detailed.light.canvas,
  );
  await expect(page.locator('body')).toHaveCSS('--design-radius', '0px');
  expect(requests).toEqual(['studio-0.4.json', 'frost-2.appearance.json']);
  await expectAllInstalled(page);
  await marketButton(page, 'Installed').click();
  await expect(marketButton(page, 'Active · Frost')).toBeDisabled();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'marketplace',
  );
  await expect(page.locator('body')).toHaveCSS(
    '--design-canvas',
    detailed.dark.canvas,
  );
  await expect(page.locator('body')).toHaveCSS(
    '--design-grid',
    detailed.dark.grid,
  );
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await marketButton(page, 'Appearances').click();
  await expectAllInstalled(page);
  await marketButton(page, 'Installed').click();
  await expect(marketButton(page, 'Appearances')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await marketButton(page, 'Remove · Frost').click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expectEmptyLibrary(page);
  await marketButton(page, 'Discover').click();
  await expect(marketButton(page, 'Appearances')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(marketButton(page, 'Apply palette · Frost')).toBeEnabled();
  expect(
    requests.filter((file) => file.endsWith('.appearance.json')),
  ).toHaveLength(1);
});

test('an extended local appearance works without a catalog and only applies after confirmation', async ({
  page,
}) => {
  await page.route('https://koxora.app/marketplace/**', (route) =>
    route.abort(),
  );
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await expect(page.locator('.market-status [role=alert]')).toBeVisible();
  const file = {
    name: 'frost.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...detailed, radius: 8 })),
  };
  const picker = page.locator('.market-files input[type=file]');
  const dialog = page.getByRole('dialog');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(file);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
  await expect(marketButton(page, 'Discover')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.setInputFiles(file);
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(page.locator('body')).toHaveCSS('--design-radius', '8px');
  await expect(marketButton(page, 'Installed')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(marketButton(page, 'Appearances')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.market-status')).toHaveCount(0);
  await expect(marketButton(page, 'Active · Frost')).toBeDisabled();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('koxora.preferences.v1')!),
    ),
  ).toMatchObject({
    marketplacePalette: { ...detailed, radius: 8 },
  });
});

test('installed designs remain available offline, can be switched and removed individually', async ({
  page,
}) => {
  await page.route('https://koxora.app/marketplace/**', (r) => r.abort());
  await page.goto('/');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  const picker = page.locator('.market-files input[type=file]');
  for (const name of ['Frost', 'Pine', 'Frost']) {
    await expect(picker).toBeEnabled();
    await picker.setInputFiles({
      name: name + '.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...detailed, name })),
    });
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Apply palette' })
      .click();
  }
  await page.reload();
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'Frost' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'Pine' }).check();
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await marketButton(page, 'Appearances').click();
  await expect(page.locator('.market-tile')).toHaveCount(0);
  await marketButton(page, 'Installed').click();
  await expect(
    page.getByRole('heading', { name: 'Appearances', level: 2, exact: true }),
  ).toBeVisible();
  const tiles = page.locator('.market-tile');
  await expect(tiles).toHaveCount(2);
  await expect(marketButton(page, 'Active · Pine')).toBeDisabled();
  const search = page.getByRole('searchbox', { name: 'Search Marketplace' });
  await search.fill('frost');
  await expect(tiles).toHaveCount(1);
  await expect(marketButton(page, 'Activate · Frost')).toBeEnabled();
  await search.fill('unknown');
  await expectEmptyLibrary(page);
  await search.clear();
  await marketButton(page, 'Remove · Pine').click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'marketplace',
  );
  await expect(tiles).toHaveCount(2);
  await marketButton(page, 'Remove · Pine').click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
  await expect(tiles).toHaveCount(1);
  await marketButton(page, 'Activate · Frost').click();
  await expect(marketButton(page, 'Active · Frost')).toBeDisabled();
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'marketplace',
  );
});
