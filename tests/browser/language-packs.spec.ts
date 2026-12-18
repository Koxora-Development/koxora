import { test, expect } from '@playwright/test';

test('local dictionaries can be selected, restored and removed, including RTL layouts', async ({
  page,
}) => {
  await page.goto('/');
  const settings = async () => {
    await page.getByRole('button', { name: 'Settings…', exact: true }).click();
    await page.getByRole('button', { name: 'Custom languages' }).click();
  };
  await settings();
  const dialog = page.getByRole('dialog');
  const select = dialog.getByRole('combobox', {
    name: 'Language',
    exact: true,
  });
  const input = dialog.locator('input[type=file][accept*=".json"]');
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
  await upload({ ...data, locale: 'en' });
  await expect(dialog.getByRole('alert')).toContainText('already available');
  await upload({ ...data, messages: { 'project.create': '{bad}' } });
  await expect(dialog.getByRole('alert')).toContainText('placeholders');
  await upload(data);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(select).toHaveValue('ar');
  await expect(
    dialog.locator('.language-pack-settings').getByRole('status'),
  ).toContainText('imported');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(
    page.getByRole('button', { name: 'مشروع جديد', exact: true }),
  ).toBeVisible();
  await settings();
  await select.selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await select.selectOption('ar');
  await dialog.getByRole('button', { name: 'Remove العربية' }).click();
  await expect(select).toHaveValue('system');
  await expect(select.locator('option[value=ar]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(
    page.getByRole('button', { name: 'New project', exact: true }),
  ).toBeVisible();
});
