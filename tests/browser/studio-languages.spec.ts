import { test, expect } from '@playwright/test';
import { locales, translate } from '../../packages/i18n/src/index';

const languages = Object.keys(locales).filter(
  (tag) => tag !== 'en' && tag !== 'de',
);
for (const tag of languages) {
  test(`Studio switches to ${tag} and retains the selection offline at 200% scale`, async ({
    page,
    context,
  }) => {
    const messages = locales[tag].messages;
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings…', exact: true }).click();
    const settings = page.getByRole('dialog');
    const select = settings.getByLabel('Language', { exact: true });
    await expect(select.locator(`option[value="${tag}"]`)).toHaveText(
      locales[tag].label,
    );
    await select.selectOption(tag);
    await expect(page.locator('html')).toHaveAttribute('lang', tag);
    await expect(
      settings.getByLabel(messages['preferences.language']!, { exact: true }),
    ).toHaveValue(tag);
    await settings
      .getByLabel(messages['preferences.scale']!, { exact: true })
      .selectOption('200');
    await settings
      .getByRole('button', { name: messages['office.close']!, exact: true })
      .click();
    const create = page.getByRole('button', {
      name: translate(tag, 'project.create'),
      exact: true,
    });
    await expect(create).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', tag);
    await expect(create).toBeVisible();
    await page.setViewportSize({ width: 640, height: 550 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    await page
      .getByRole('button', { name: messages['office.settings']!, exact: true })
      .click();
    const restored = settings.getByLabel(messages['preferences.language']!, {
      exact: true,
    });
    await expect(restored).toHaveValue(tag);
    await restored.focus();
    await restored.press('Escape');
    await expect(settings).toHaveCount(0);
  });
}

test('switching languages leaves saved diagram names alone', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const field = page.getByRole('textbox', {
    name: 'Project name',
    exact: true,
  });
  const name = 'Ölçü • Zażółć • Ideias • Київ • Iași';
  await field.fill(name);
  await field.press('Enter');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  await page.getByLabel('Language', { exact: true }).selectOption('es');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: translate('es', 'office.close'), exact: true })
    .click();
  await expect(
    page.getByRole('textbox', {
      name: translate('es', 'project.name'),
      exact: true,
    }),
  ).toHaveValue(name);
});
