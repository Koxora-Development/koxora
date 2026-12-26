import { readFileSync } from 'node:fs';
import { expect, test } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { importProject } from '../../packages/project/src/index';
import en from '../../packages/i18n/src/locales/en.json' with { type: 'json' };

test('offline icon libraries keep distinct names, paths and project kinds', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 890 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en' }),
    ),
  );
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: en['start.blank'], exact: true })
    .click();
  await expect(page.locator('.save-status')).toHaveText(en['project.saved']);
  await context.setOffline(true);
  const canvas = page.getByRole('region', {
    name: en['canvas.navigation'],
    exact: true,
  });
  const dialog = page.getByRole('dialog', {
    name: en['palette.fullCatalogTitle'],
  });
  const library = dialog.getByRole('combobox');
  const open = () =>
    activateOfficeMenu(
      page,
      en['office.menu.insert'],
      en['office.menu.insertShapes'],
    );
  await open();
  await expect(library.locator('optgroup option')).toHaveCount(0);
  await dialog
    .getByRole('button', { name: en['palette.externalLibraries'] })
    .click();
  const providers = page.getByRole('dialog', {
    name: en['palette.externalLibraries'],
  });
  await providers
    .getByRole('button', { name: en['palette.selectAllCategories'] })
    .click();
  await providers.getByRole('button', { name: en['office.close'] }).click();
  await expect(library.locator('optgroup option')).toHaveCount(17);
  await expect(dialog.locator('[data-library-kind]')).toHaveCount(48);
  await dialog.getByRole('searchbox').fill('heart');
  const drawings: string[] = [];
  for (const provider of [
    'iconoir-regular',
    'iconoir-solid',
    'feather',
    'bi',
  ]) {
    await library.selectOption(provider);
    const item = dialog.locator(
      '[data-library-kind="icon-' + provider + '-heart"]',
    );
    await expect(item).toBeVisible();
    await expect(item).toContainText('Heart');
    drawings.push((await item.locator('path').first().getAttribute('d')) ?? '');
  }
  expect(new Set(drawings).size).toBe(4);
  for (const [index, provider] of [
    'iconoir-regular',
    'iconoir-solid',
  ].entries()) {
    if (index) await open();
    await library.selectOption(provider);
    await dialog.getByRole('searchbox').fill('heart');
    await dialog
      .locator('[data-library-kind="icon-' + provider + '-heart"]')
      .click();
    await expect(canvas).toBeFocused();
    const box = (await canvas.boundingBox())!;
    const x = box.x + box.width / 2 - 150 + index * 170;
    const y = box.y + box.height / 2 - 65;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 115, y + 100, { steps: 6 });
    const preview = canvas.locator('[data-node-id="preview"]');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveText('');
    await expect(canvas.locator('.canvas-welcome')).toBeHidden();
    const previewPath = preview.locator('[data-shape-paint] path').first();
    await expect(previewPath).toBeVisible();
    // Pointer moves are batched in requestAnimationFrame. Read the actual
    // preview after the last scheduled render, not the first visible frame.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    const geometry = await previewPath.getAttribute('d');
    await page.mouse.up();
    await expect(preview).toHaveCount(0);
    const artwork = canvas.locator('[data-node-id] [data-shape-paint]');
    await expect(artwork).toHaveCount(index + 1);
    const path = artwork.nth(index).locator('path').first();
    await expect(path).toHaveAttribute('d', geometry!);
    await expect(path).toHaveAttribute(index ? 'fill' : 'stroke', '#2563eb');
    await expect(path).toHaveAttribute(index ? 'stroke' : 'fill', 'none');
    await expect(page.locator('.save-status')).toHaveText(en['project.saved']);
  }
  await open();
  await dialog
    .getByRole('button', { name: en['palette.externalLibraries'] })
    .click();
  await providers
    .getByRole('button', { name: en['palette.clearCategories'] })
    .click();
  await providers.getByRole('button', { name: en['office.close'] }).click();
  await expect(library.locator('optgroup option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(canvas.locator('[data-node-id] [data-shape-paint]')).toHaveCount(
    2,
  );
  const paths = await canvas
    .locator('[data-node-id] [data-shape-paint] path')
    .evaluateAll((elements) => elements.map((el) => el.getAttribute('d')!));
  const archive = page.waitForEvent('download');
  await page
    .getByRole('button', { name: en['export.download'], exact: true })
    .click();
  const saved = await importProject(
    new Uint8Array(readFileSync((await (await archive).path())!)),
  );
  expect(saved.manifest.requiredFeatures).toContain('external-symbols-v1');
  expect(saved.documents[0].pages[0].nodes.map((node) => node.kind)).toEqual([
    'icon-iconoir-regular-heart',
    'icon-iconoir-solid-heart',
  ]);
  await activateOfficeMenu(
    page,
    en['office.menu.file'],
    en['office.menu.export'],
    en['office.menu.pageImage'],
  );
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: en['diagramExport.confirm'], exact: true })
    .click();
  const svg = readFileSync((await (await pending).path())!, 'utf8');
  for (const path of paths) expect(svg).toContain(path);
  expect(svg).not.toContain('<script');
});

test('the license dialog lists offline notices for bundled fonts and artwork', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, {
          once: true,
        }),
      );
  });
  await context.setOffline(true);
  await activateOfficeMenu(page, en['office.menu.help'], en['license.title']);
  const dialog = page.getByRole('dialog', { name: en['license.title'] });
  const select = dialog.getByRole('combobox');
  await select.selectOption('external-icons');
  await expect(dialog.locator('pre')).toContainText('Remix Icon');
  await select.selectOption('iconoir');
  await expect(dialog.locator('pre')).toContainText('Luca Burgio');
  await select.selectOption('font-caveat');
  await expect(dialog.locator('pre')).toContainText('SIL OPEN FONT LICENSE');
});
