import { test, expect } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';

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
    await page.getByRole('button', { name: 'Languages', exact: true }).click();
  };
  const dialog = page.getByRole('dialog');
  const select = dialog.getByRole('combobox', {
    name: 'Language',
    exact: true,
  });
  const local = page.getByRole('region', { name: 'Custom languages' });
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
  await expect(local).toBeVisible();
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
  await expect(local.getByRole('button')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await upload(data);
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(local.getByRole('button', { name: /^Active/ })).toBeDisabled();
  await expect(page.locator('.notification.success')).toContainText('imported');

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
  await page.setViewportSize({ width: 390, height: 800 });
  await languages();
  await local.getByRole('button', { name: /^Activate/ }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const remove = local.getByRole('button', { name: 'Remove العربية' });
  await remove.scrollIntoViewIfNeeded();
  await expect(remove).toBeInViewport({ ratio: 0.99 });
  expect(
    await local.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await remove.click();
  await expect(remove).toHaveCount(0);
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
