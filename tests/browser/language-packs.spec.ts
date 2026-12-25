import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';
import { expectEmptyLibrary, marketButton } from './marketplace-local';

test('Marketplace manages custom languages offline and Settings retains language selection', async ({
  page,
  context,
}) => {
  await page.goto('/');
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
  const settings = () =>
    page.getByRole('button', { name: 'Settings…', exact: true }).click();
  const languages = async () => {
    await activateOfficeMenu(page, 'File', 'Marketplace');
    await marketButton(page, 'Languages').click();
  };
  const dialog = page.getByRole('dialog');
  const select = dialog.getByRole('combobox', {
    name: 'Language',
    exact: true,
  });
  const local = page.locator('.market-tile');
  const input = page.locator('.market-browser input[type=file]');
  const data = {
    version: 1,
    namespace: 'studio',
    locale: 'ar',
    label: 'العربية',
    direction: 'rtl',
    messages: { 'project.create': 'مشروع جديد' },
  };
  const upload = (value: unknown) =>
    input.setInputFiles({
      name: 'ar.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(value)),
    });

  await languages();
  await expect(page.locator('.market-status')).toContainText('unavailable');
  await expect(input).toHaveAttribute('accept', '.json,application/json');
  await expect(local).toHaveCount(0);
  await upload({ ...data, locale: 'en' });
  await expect(page.locator('.notification.error')).toContainText(
    'already available',
  );
  await upload({ ...data, messages: { 'project.create': '{bad}' } });
  await expect(page.locator('.notification.error')).toContainText(
    'placeholders',
  );
  await upload(data);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(marketButton(page, 'Discover')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(local).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await upload(data);
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(marketButton(page, 'Installed')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(marketButton(page, 'Languages')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page.getByRole('heading', { name: 'Languages', level: 2, exact: true }),
  ).toBeVisible();
  await expect(local).toHaveCount(1);
  await expect(marketButton(page, 'Active · العربية')).toBeDisabled();
  await expect(page.locator('.notification.success')).toContainText('imported');
  await upload({
    ...data,
    messages: { 'project.create': 'Different content' },
  });
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(page.locator('.notification.error')).toContainText(
    'already available',
  );
  await expect(local).toHaveCount(1);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(
    page.getByRole('button', { name: 'مشروع جديد', exact: true }),
  ).toBeVisible();
  await settings();
  await expect(select).toHaveValue('ar');
  await expect(dialog.getByText('Custom languages')).toHaveCount(0);
  await expect(dialog.locator('input[type=file][accept*=".json"]')).toHaveCount(
    0,
  );
  await select.selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await dialog
    .getByRole('combobox', { name: 'Interface scale' })
    .selectOption('200');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 800 });
  await page
    .locator('.start-actions')
    .getByRole('button', { name: 'Marketplace', exact: true })
    .click();
  await marketButton(page, 'Languages').click();
  await expect(local).toHaveCount(0);
  await marketButton(page, 'Installed').click();
  await expect(marketButton(page, 'Languages')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await marketButton(page, 'Activate · العربية').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const remove = local.getByRole('button', { name: 'Remove العربية' });
  await remove.scrollIntoViewIfNeeded();
  await expect(remove).toBeInViewport({ ratio: 0.99 });
  expect(
    await local.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await remove.click();
  await expect(dialog).toContainText('العربية');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(remove).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await remove.click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(remove).toHaveCount(0);
  await expectEmptyLibrary(page);
  await expect(
    page.getByRole('button', { name: 'Import and use language…' }),
  ).toBeFocused();
  await settings();
  await expect(select).toHaveValue('system');
  await expect(select.locator('option[value=ar]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(
    page.getByRole('button', { name: 'New project', exact: true }),
  ).toBeVisible();
});

const it = test.extend({ serviceWorkers: 'block' });

it('a stale Marketplace tab cannot replace another tab’s new language with a different file for the same locale', async ({
  page,
  context,
}) => {
  await context.route('https://koxora.app/marketplace/**', (route) =>
    route.abort(),
  );
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto('/');
    await activateOfficeMenu(tab, 'File', 'Marketplace');
    await expect(tab.locator('.market-browser input[type=file]')).toBeEnabled();
  }
  const file = 'docs/examples/language-pack.fr-CA.json';
  const alternative = JSON.parse(readFileSync(file, 'utf8'));
  alternative.messages['project.create'] = 'Projet alternatif';
  await other.locator('.market-browser input[type=file]').setInputFiles({
    name: 'fr-CA.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(alternative)),
  });
  const stale = other
    .getByRole('dialog')
    .getByRole('button', { name: 'Install' });
  await expect(stale).toBeVisible();
  await page.locator('.market-browser input[type=file]').setInputFiles(file);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Install' })
    .click();
  await expect(marketButton(page, 'Installed')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(marketButton(page, 'Languages')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await stale.click();
  await expect(other.locator('.notification.error')).toContainText(
    'Languages changed in another window',
  );
  await expect(marketButton(other, 'Discover')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await other.reload();
  await expect(
    other.getByRole('button', { name: 'Nouveau projet', exact: true }),
  ).toBeVisible();
  await activateOfficeMenu(other, 'File', 'Marketplace');
  await marketButton(other, 'Installed').click();
  await expect(other.locator('.market-tile')).toHaveCount(1);
  await expect(other.locator('.market-sample')).toContainText('Nouveau projet');
});
