import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('Help provides the Studio license offline and opens the source on request', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const help = page.getByRole('menuitem', { name: 'Help', exact: true });
  await expect(help).toBeVisible();
  await context.setOffline(true);
  await help.click();
  await page.getByRole('menuitem', { name: 'License and source code' }).click();
  const dialog = page.getByRole('dialog', { name: 'License and source code' });
  await expect(dialog.locator('pre')).toHaveText(
    readFileSync('LICENSE', 'utf8'),
  );
  expect(context.pages()).toHaveLength(1);
  await context.setOffline(false);
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Source</title>' }),
  );
  const opened = context.waitForEvent('page');
  await dialog.getByRole('button', { name: 'Source code on GitHub' }).click();
  const source = await opened;
  const repository = 'https://github.com/Koxora-Development/koxora';
  const commit = spawnSync('git', ['log', '-1', '--format=%H'], {
    encoding: 'utf8',
  }).stdout?.trim();
  await expect(source).toHaveURL(
    commit ? `${repository}/tree/${commit}` : repository,
  );
  await source.close();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
});

test('guest startup follows a German OS with no backend requests', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  const external: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL!)) external.push(request.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Projektbibliothek',
  );
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page
    .getByRole('button', { name: 'Einstellungen …', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  for (const name of ['Sprache', 'Darstellung']) {
    if (name === 'Darstellung')
      await dialog
        .getByRole('button', { name: 'Erscheinungsbild', exact: true })
        .click();
    await expect(
      dialog.getByRole('combobox', { name, exact: true }),
    ).toHaveValue('system');
  }
  expect(
    await page.evaluate(() => localStorage.getItem('koxora.preferences.v1')),
  ).toBeNull();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});
test('language and dark theme persist across offline reload without changing document data', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem('synthetic.project', 'My unchanged diagram'),
  );
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await page
    .getByRole('button', { name: 'Erscheinungsbild', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Darstellung', exact: true })
    .selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Projektbibliothek',
  );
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
  await page
    .getByRole('button', { name: 'Einstellungen …', exact: true })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('combobox', { name: 'Sprache', exact: true }),
  ).toHaveValue('de');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.office-statusbar')).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem('synthetic.project')),
  ).toBe('My unchanged diagram');
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Sprache', exact: true })
    .selectOption('en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Project library',
  );
});
test('blocked preference storage leaves a usable localized session', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('Storage disabled');
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await expect(page.getByRole('alert')).toContainText('für diese Sitzung');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});
test('responsive shell has no horizontal overflow and supports keyboard skip navigation', async ({
  page,
}) => {
  await page.goto('/');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to workspace' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Project library', exact: true }),
  ).toBeVisible();
});
