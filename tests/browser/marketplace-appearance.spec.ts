import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';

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

test('Marketplace verifies the enhanced design and restores both modes after confirmation', async ({
  page,
}) => {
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
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    requests.push(file);
    if (file !== 'studio-0.4.json' && file !== 'frost-2.appearance.json')
      return route.abort();
    return route.fulfill({
      json: file === 'studio-0.4.json' ? catalog : detailed,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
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
  await picker.setInputFiles(file);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
  await picker.setInputFiles(file);
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(page.locator('body')).toHaveCSS('--design-radius', '8px');
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('koxora.preferences.v1')!),
    ),
  ).toMatchObject({
    marketplacePalette: { ...detailed, radius: 8 },
  });
});
