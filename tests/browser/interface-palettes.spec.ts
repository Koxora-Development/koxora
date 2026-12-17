import { expect, test, type Page } from '@playwright/test';

async function settings(page: Page) {
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  return page.getByRole('dialog');
}

function stored(page: Page) {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem('koxora.preferences.v1') ?? 'null'),
  );
}

test('keyboard preview is separate from other preference writes and can be cancelled', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await settings(page);
  const classic = dialog.getByRole('radio', { name: 'Classic' });
  const lagoon = dialog.getByRole('radio', { name: 'Lagoon' });
  const body = page.locator('body');
  await classic.focus();
  await page.keyboard.press('ArrowDown');
  await expect(lagoon).toBeChecked();
  await expect(body).toHaveAttribute('data-palette', 'lagoon');
  expect(await stored(page)).toBeNull();
  await dialog
    .getByRole('combobox', { name: 'Appearance' })
    .selectOption('dark');
  expect(await stored(page)).toMatchObject({
    palette: 'classic',
    theme: 'dark',
  });
  await dialog.getByRole('button', { name: 'Cancel preview' }).click();
  await expect(classic).toBeFocused();
  await expect(body).toHaveAttribute('data-palette', 'classic');
  await lagoon.check();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(body).toHaveAttribute('data-palette', 'classic');
  expect(await stored(page)).toMatchObject({
    palette: 'classic',
    theme: 'dark',
  });
});

test('applied palette survives offline restart, follows the system and supports reset preview', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const dialog = await settings(page);
  const body = page.locator('body');
  await dialog.getByRole('radio', { name: 'Amber' }).check();
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(dialog.getByRole('radio', { name: 'Amber' })).toBeFocused();
  expect(await stored(page)).toMatchObject({
    palette: 'amber',
    theme: 'system',
    locale: 'system',
  });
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
  await expect(body).toHaveAttribute('data-palette', 'amber');
  const light = await body.evaluate((el) => getComputedStyle(el).color);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(body).not.toHaveCSS('color', light);
  await settings(page);
  await dialog.getByRole('button', { name: 'Reset to Classic' }).click();
  await expect(body).toHaveAttribute('data-palette', 'classic');
  expect((await stored(page)).palette).toBe('amber');
  await dialog.getByRole('button', { name: 'Cancel preview' }).click();
  await expect(body).toHaveAttribute('data-palette', 'amber');
  await dialog.getByRole('button', { name: 'Reset to Classic' }).click();
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  expect((await stored(page)).palette).toBe('classic');
  await expect(
    dialog.getByRole('button', { name: 'Reset to Classic' }),
  ).toBeDisabled();
});

test('blocked storage keeps a visible warning for the session-only choice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error('Storage unavailable');
    };
  });
  await page.goto('/');
  const dialog = await settings(page);
  await dialog.getByRole('radio', { name: 'High contrast' }).check();
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(dialog.getByRole('status')).toContainText(
    'Preferences cannot be saved',
  );
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'contrast',
  );
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
});

test('German palette controls remain reachable with larger targets at every interface scale', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto('/');
  const dialog = await settings(page);
  await dialog
    .getByRole('checkbox', { name: 'Enhanced accessibility' })
    .check();
  await dialog.getByRole('combobox', { name: 'Language' }).selectOption('de');
  for (const scale of ['100', '125', '150', '175', '200']) {
    await dialog
      .getByRole('combobox', { name: 'Oberflächenskalierung' })
      .selectOption(scale);
    await expect(page.locator('html')).toHaveAttribute('data-ui-scale', scale);
    const radio = dialog.getByRole('radio', { name: 'Hoher Kontrast' });
    await radio.check();
    await expect(radio).toBeInViewport();
    const apply = dialog.getByRole('button', { name: 'Palette übernehmen' });
    await apply.scrollIntoViewIfNeeded();
    await expect(apply).toBeInViewport({ ratio: 0.99 });
    const overflow = await dialog.evaluate((root) =>
      [
        root,
        ...root.querySelectorAll(
          '.office-settings-content, .interface-palettes, .interface-palettes label, .interface-palettes button',
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.textContent),
    );
    expect(overflow).toEqual([]);
    await dialog.getByRole('button', { name: 'Vorschau abbrechen' }).click();
  }
});

test('both schemes keep text, selected options, inactive actions and focus legible in each palette', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  const dialog = await settings(page);
  for (const scheme of ['light', 'dark'] as const) {
    await dialog
      .getByRole('combobox', { name: 'Appearance' })
      .selectOption(scheme);
    for (const option of await dialog.getByRole('radio').all()) {
      await option.check();
      const colors = await page.locator('body').evaluate((body) => {
        const styles = getComputedStyle(body);
        function luminance(token: string) {
          // Vite can shorten six-digit tokens in the production stylesheet.
          const css = styles.getPropertyValue(token).trim();
          const hex =
            css.length === 4
              ? '#' + [...css.slice(1)].map((digit) => digit + digit).join('')
              : css;
          const [red, green, blue] = [1, 3, 5].map((offset) => {
            const channel =
              Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
            return channel <= 0.04045
              ? channel / 12.92
              : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return red * 0.2126 + green * 0.7152 + blue * 0.0722;
        }
        function ratio(a: string, b: string) {
          const values = [luminance(a), luminance(b)];
          return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
        }
        return {
          body: ratio('--ink', '--surface'),
          hint: ratio('--muted', '--surface'),
          disabled: ratio('--muted', '--surface-muted'),
          selected: ratio('--accent', '--accent-soft'),
          action: ratio('--primary-ink', '--primary'),
          focus: ratio('--accent', '--surface'),
        };
      });
      for (const [role, ratio] of Object.entries(colors)) {
        expect(
          ratio,
          [scheme, await option.inputValue(), role].join(' '),
        ).toBeGreaterThanOrEqual(role === 'focus' ? 3 : 4.5);
      }
    }
  }
});

test('native radio selection remains keyboard-visible in forced colors', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Forced colors emulation is checked with Chromium.',
  );
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  const dialog = await settings(page);
  await dialog.getByRole('radio', { name: 'Classic' }).focus();
  await page.keyboard.press('ArrowUp');
  const contrast = dialog.getByRole('radio', { name: 'High contrast' });
  await expect(contrast).toBeFocused();
  await expect(contrast).toBeChecked();
  await expect(contrast.locator('..')).toHaveCSS('outline-style', 'solid');
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(contrast).toBeChecked();
});

test('the inset focus indicator on Apply contrasts with the primary fill', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  const dialog = await settings(page);
  await dialog
    .getByRole('combobox', { name: 'Appearance' })
    .selectOption('dark');
  const apply = dialog.getByRole('button', { name: 'Apply palette' });
  for (const enhanced of [false, true]) {
    await dialog
      .getByRole('checkbox', { name: 'Enhanced accessibility' })
      .setChecked(enhanced);
    for (const option of ['Lagoon', 'Amber', 'High contrast']) {
      const radio = dialog.getByRole('radio', { name: option });
      await radio.check();
      await radio.focus();
      await page.keyboard.press('Tab');
      await expect(apply).toBeFocused();
      const colors = await apply.evaluate((node) => {
        const { outlineColor, outlineStyle, backgroundColor, color } =
          getComputedStyle(node);
        return { outlineColor, outlineStyle, backgroundColor, color };
      });
      expect(colors.outlineStyle).toBe('solid');
      expect(colors.outlineColor).toBe(colors.color);
      expect(colors.outlineColor).not.toBe(colors.backgroundColor);
    }
  }
});
