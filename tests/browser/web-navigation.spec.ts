import { expect, test } from '@playwright/test';
import { translate } from '../../packages/i18n/src/index';

test('global settings live under File and the gear stays available', async ({
  page,
}) => {
  await page.goto('/');
  const menu = (name: string) =>
    page.getByRole('menubar').getByRole('menuitem', { name, exact: true });
  await expect(menu('Edit')).toBeDisabled();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await menu('Edit').click();
  await expect(
    page.getByRole('menuitem', { name: 'Settings…', exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await menu('File').click();
  await page.getByRole('menuitem', { name: 'Settings…', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Settings…' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Settings…', exact: true }),
  ).toBeVisible();
});

for (const locale of ['de', 'en', 'sv']) {
  test(`legal notice and privacy links preserve the workspace in ${locale}`, async ({
    page,
  }) => {
    await page.addInitScript(
      (locale) =>
        localStorage.setItem(
          'koxora.preferences.v1',
          JSON.stringify({ locale }),
        ),
      locale,
    );
    await page.setViewportSize({ width: 1320, height: 900 });
    await page.goto('/');
    const base = `https://koxora.app/${locale === 'de' ? 'de' : 'en'}/`;
    const help = page.getByRole('menubar').getByRole('menuitem', {
      name: translate(locale, 'office.menu.help'),
      exact: true,
    });
    const menu = page.getByRole('menu', {
      name: translate(locale, 'office.menu.help'),
    });
    const privacy = menu.getByRole('menuitem', {
      name: translate(locale, 'legal.privacy'),
    });
    await expect(page.locator('header a[href*="koxora.app"]')).toHaveCount(0);
    for (const narrow of [false, true]) {
      if (narrow) {
        await page.setViewportSize({ width: 320, height: 770 });
        await page
          .getByRole('button', {
            name: translate(locale, 'project.create'),
            exact: true,
          })
          .click();
        await expect(page.locator('.interactive-canvas')).toHaveAttribute(
          'data-camera',
          /zoom/,
        );
      }
      await expect(help).toBeInViewport({ ratio: 0.95 });
      await help.click();
      for (const [name, path] of [
        ['legal.notice', 'legal-notice'],
        ['legal.privacy', 'privacy-policy'],
      ] as const) {
        const link = menu.getByRole('menuitem', {
          name: translate(locale, name),
          exact: true,
        });
        await expect(link).toBeInViewport();
        await expect(link).toHaveAttribute('href', base + path + '/');
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
      await page.keyboard.press('End');
      await expect(privacy).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(help).toBeFocused();
    }
  });
}

test('Help opens the privacy policy in a separate tab and keeps the editor open', async ({
  page,
  context,
}) => {
  const url = 'https://koxora.app/en/privacy-policy/';
  await context.route(url, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Privacy</title>' }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Help', exact: true })
    .click();
  const tab = context.waitForEvent('page');
  await page.getByRole('menuitem', { name: 'Privacy policy' }).click();
  const policy = await tab;
  await expect(policy).toHaveURL(url);
  expect(
    await policy.evaluate(
      () => window.opener === null && document.referrer === '',
    ),
  ).toBe(true);
  await policy.close();
  await expect(page.locator('.interactive-canvas')).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('Help remains in reach without covering the focused menu at 200% in Polish', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'pl', guiScale: 200, accessibility: true }),
    ),
  );
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/');
  const bar = page.getByRole('menubar');
  const help = bar.getByRole('menuitem', {
    name: translate('pl', 'office.menu.help'),
    exact: true,
  });
  await expect(help).toBeInViewport({ ratio: 0.98 });
  await help.press('Home');
  // The disabled Edit menu is skipped until a project is open.
  await expect(
    bar.getByRole('menuitem', {
      name: translate('pl', 'office.menu.edit'),
      exact: true,
    }),
  ).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  const view = bar.getByRole('menuitem', {
    name: translate('pl', 'office.menu.view'),
    exact: true,
  });
  await expect(view).toBeFocused();
  await expect(view).toBeInViewport({ ratio: 0.98 });
  await expect(help).toBeInViewport({ ratio: 0.98 });
  await expect
    .poll(async () =>
      view.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ),
        );
      }),
    )
    .toBe(true);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('menu', { name: translate('pl', 'office.menu.view') }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await help.click();
  await expect(
    page.getByRole('menuitem', { name: translate('pl', 'legal.privacy') }),
  ).toBeInViewport();
});
