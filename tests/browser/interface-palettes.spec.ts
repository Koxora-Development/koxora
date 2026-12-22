import { expect, test, type Page } from '@playwright/test';

async function settings(page: Page) {
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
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
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('checkbox', { name: 'Enhanced accessibility' })
    .check();
  await dialog.getByRole('combobox', { name: 'Language' }).selectOption('de');
  for (const scale of ['100', '125', '150', '175', '200']) {
    await dialog
      .getByRole('combobox', { name: 'Oberflächenskalierung' })
      .selectOption(scale);
    await expect(page.locator('html')).toHaveAttribute('data-ui-scale', scale);
    await dialog
      .getByRole('button', { name: 'Erscheinungsbild', exact: true })
      .click();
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
    await dialog
      .getByRole('button', { name: 'Allgemein', exact: true })
      .click();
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
    await dialog.getByRole('button', { name: 'General', exact: true }).click();
    await dialog
      .getByRole('checkbox', { name: 'Enhanced accessibility' })
      .setChecked(enhanced);
    await dialog
      .getByRole('button', { name: 'Appearance', exact: true })
      .click();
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

test('a personal palette can be edited, saved, reused and canceled independently of the color scheme', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto('/');
  const dialog = await settings(page);
  const body = page.locator('body');
  const custom = dialog.getByRole('radio', { name: /^Custom/ });
  await custom.check();
  await dialog.getByLabel('Palette name').fill('Evening');
  await dialog.getByLabel('Accent color').fill('#ad1098');
  await dialog.getByLabel('Surface tint').fill('#83a6f1');
  const brightness = dialog.getByRole('slider', { name: 'Brightness' });
  await brightness.press('Home');
  await dialog.getByRole('slider', { name: 'Contrast' }).press('End');
  await expect(body).toHaveAttribute('data-palette', 'custom');
  const token = () =>
    body.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--surface').trim(),
    );
  const before = await token();
  await brightness.press('End');
  await expect.poll(token).not.toBe(before);
  await dialog.getByRole('radio', { name: 'Classic', exact: true }).check();
  await custom.check();
  await expect(dialog.getByLabel('Palette name')).toHaveValue('Evening');
  await expect(dialog.getByLabel('Accent color')).toHaveValue('#ad1098');
  await expect(brightness).toHaveValue('100');
  const applied = await token();
  await expect(
    dialog.getByRole('combobox', { name: 'Appearance' }),
  ).toHaveValue('system');
  expect(await stored(page)).toBeNull();
  const apply = dialog.getByRole('button', { name: 'Apply palette' });
  await apply.click();
  const personal = {
    version: 1,
    name: 'Evening',
    accent: '#ad1098',
    surface: '#83a6f1',
    brightness: 100,
    contrast: 100,
  };
  expect(await stored(page)).toMatchObject({
    palette: 'custom',
    customPalette: personal,
  });
  await dialog.getByRole('radio', { name: 'Forest' }).check();
  await apply.click();
  expect(await stored(page)).toMatchObject({
    palette: 'forest',
    customPalette: personal,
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
  await settings(page);
  await custom.check();
  await expect(dialog.getByLabel('Palette name')).toHaveValue('Evening');
  expect(await token()).toBe(applied);
  await apply.click();
  await dialog.getByLabel('Palette name').fill('Evening draft');
  await dialog.getByRole('radio', { name: 'Slate', exact: true }).check();
  await custom.check();
  await expect(dialog.getByLabel('Palette name')).toHaveValue('Evening draft');
  await brightness.press('Home');
  await dialog.getByRole('button', { name: 'Cancel preview' }).click();
  await expect(brightness).toHaveValue('100');
  await expect.poll(token).toBe(applied);
  await expect(dialog.getByLabel('Palette name')).toHaveValue('Evening');
  await page.setViewportSize({ width: 320, height: 600 });
  await dialog.getByRole('button', { name: 'General', exact: true }).click();
  await dialog
    .getByRole('combobox', { name: 'Interface scale' })
    .selectOption('200');
  await dialog.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(brightness).toHaveValue('100');
  const editor = dialog.locator('.personal-palette');
  expect(
    await editor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await brightness.press('Home');
  await page.keyboard.press('Escape');
  await expect(body).toHaveAttribute('data-palette', 'custom');
  expect(await stored(page)).toMatchObject({
    palette: 'custom',
    customPalette: personal,
  });
});

test('custom workspace colors follow the active theme and survive cancellation and restart', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const dialog = await settings(page);
  const details = dialog.getByText('Fine-tune colors', { exact: true });
  const light = dialog.getByRole('button', { name: 'Light', exact: true });
  const dark = dialog.getByRole('button', { name: 'Dark', exact: true });
  const workspace = dialog.getByRole('textbox', {
    name: 'Hex value for Workspace',
    exact: true,
  });
  const canvas = () =>
    page
      .locator('body')
      .evaluate((body) =>
        getComputedStyle(body)
          .getPropertyValue('--design-canvas')
          .trim()
          .toLowerCase(),
      );
  const apply = dialog.getByRole('button', { name: 'Apply palette' });
  await dialog.getByRole('radio', { name: /^Custom/ }).check();
  await details.click();
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  await workspace.fill('#eef4fa');
  await workspace.blur();
  await expect.poll(canvas).toBe('#eef4fa');
  await dark.click();
  await expect(light).toHaveAttribute('aria-pressed', 'false');
  const defaultDark = await workspace.inputValue();
  await workspace.fill('#111523');
  await workspace.blur();
  // The editing mode is independent of the application's color scheme.
  await expect.poll(canvas).toBe('#eef4fa');
  expect(await stored(page)).toBeNull();
  await apply.click();
  const saved = await stored(page);
  expect(saved).toMatchObject({
    palette: 'custom',
    theme: 'system',
    customPalette: {
      light: { canvas: '#eef4fa' },
      dark: { canvas: '#111523' },
    },
  });

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect.poll(canvas).toBe('#111523');
  await settings(page);
  await details.click();
  await expect(dark).toHaveAttribute('aria-pressed', 'true');
  await expect(workspace).toHaveValue('#111523');
  await dialog.getByRole('button', { name: 'Reset Workspace' }).click();
  await expect(workspace).toHaveValue(defaultDark);
  await expect.poll(canvas).not.toBe('#111523');
  await dialog.getByRole('button', { name: 'Cancel preview' }).click();
  await expect.poll(canvas).toBe('#111523');
  expect(await stored(page)).toEqual(saved);

  await page.keyboard.press('Escape');
  await settings(page);
  await details.click();
  await dialog
    .getByRole('button', { name: 'Reset colors for this mode' })
    .click();
  await expect(workspace).toHaveValue(defaultDark);
  await apply.click();
  const { customPalette } = await stored(page);
  expect(customPalette.dark?.canvas).toBeUndefined();
  expect(customPalette.light.canvas).toBe('#eef4fa');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(canvas).toBe('#eef4fa');
});

test('fine-tuning and scaled corner controls stay reachable at 200% on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('combobox', { name: 'Interface scale' })
    .selectOption('200');
  await dialog.getByRole('button', { name: 'Appearance', exact: true }).click();
  await dialog.getByRole('radio', { name: /^Custom/ }).check();
  await dialog.getByText('Fine-tune colors', { exact: true }).click();
  await expect(
    dialog.getByRole('textbox', { name: /^Hex value for / }),
  ).toHaveCount(9);
  const grid = dialog.getByRole('textbox', { name: 'Hex value for Grid' });
  const radius = dialog.getByRole('slider', { name: 'Corner radius' });
  const apply = dialog.getByRole('button', { name: 'Apply palette' });
  const appearance = dialog.getByRole('combobox', { name: 'Appearance' });
  for (const control of [grid, radius, apply]) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 0.99 });
  }
  await radius.press('Home');
  await expect(appearance).toHaveCSS('border-top-left-radius', '0px');
  await radius.press('End');
  await expect(radius).toHaveValue('12');
  await expect(appearance).toHaveCSS('border-top-left-radius', '24px');
  const overflow = await dialog
    .locator(
      '.interface-palettes, .office-settings-content, .interface-palettes details',
    )
    .evaluateAll((elements) =>
      elements
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName),
    );
  expect(overflow).toEqual([]);
  await apply.click();
  expect((await stored(page)).customPalette.radius).toBe(12);
});

test('the appearance dropdown follows its palette and keeps keyboard selection', async ({
  page,
  browserName,
  isMobile,
}) => {
  await page.goto('/');
  const dialog = await settings(page);
  await dialog.getByRole('radio', { name: 'Rose', exact: true }).check();
  const scheme = dialog.getByRole('combobox', { name: 'Appearance' });
  await scheme.selectOption('dark');
  const colors = await scheme.evaluate((el) => {
    const field = getComputedStyle(el);
    const option = getComputedStyle(el.querySelector('option')!);
    return [
      field.color,
      field.backgroundColor,
      option.color,
      option.backgroundColor,
    ];
  });
  expect(colors[0]).not.toBe(colors[1]);
  expect(colors.slice(2)).toEqual(colors.slice(0, 2));
  if (browserName === 'chromium' && !isMobile) {
    await scheme.focus();
    await scheme.press('Alt+ArrowDown');
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(scheme).toHaveValue('system');
    await expect(dialog).toBeVisible();
  }
});

test('palette previews change the workspace and grid without editing document defaults', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const read = () =>
    page.locator('.interactive-canvas').evaluate((el) => ({
      background: getComputedStyle(el).backgroundColor,
      grid: getComputedStyle(el.querySelector('.grid-dot')!).fill,
      defaults: ['--surface', '--canvas', '--ink', '--grid'].map((name) =>
        getComputedStyle(document.documentElement).getPropertyValue(name),
      ),
    }));
  const classic = await read();
  const dialog = await settings(page);
  const previews = [classic];
  for (const name of [/^Rose/, /^Lagoon/, /^Custom/]) {
    await dialog.getByRole('radio', { name }).check();
    const current = await read();
    expect(current.defaults).toEqual(classic.defaults);
    for (const previous of previews) {
      expect(current.background).not.toEqual(previous.background);
      expect(current.grid).not.toEqual(previous.grid);
    }
    previews.push(current);
  }
  await dialog.getByLabel('Surface tint').fill('#ad1098');
  expect((await read()).background).not.toEqual(previews.at(-1)!.background);
  await dialog.getByRole('button', { name: 'Cancel preview' }).click();
  expect(await read()).toEqual(classic);
  await page.keyboard.press('Escape');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});

test('installed themes accept local overrides without replacing the personal palette', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const personal = {
    version: 1,
    name: 'Evening',
    accent: '#aa88aa',
    surface: '#4d5098',
    brightness: 42,
    contrast: 60,
  };
  const market = {
    ...personal,
    name: 'Fjord',
    dark: { canvas: '#122636' },
    radius: 5,
  };
  await page.evaluate(
    ({ personal, market }) =>
      localStorage.setItem(
        'koxora.preferences.v1',
        JSON.stringify({
          palette: 'marketplace',
          customPalette: personal,
          marketplacePalette: market,
        }),
      ),
    { personal, market },
  );
  await page.reload();
  const dialog = await settings(page);
  await dialog.getByText('Fine-tune colors', { exact: true }).click();
  const input = dialog.getByRole('textbox', {
    name: 'Hex value for Workspace',
  });
  const apply = dialog.getByRole('button', { name: 'Apply palette' });
  await input.fill('not a color');
  await expect(apply).toBeDisabled();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.fill('081b24');
  await expect(page.locator('body')).toHaveCSS('--design-canvas', '#081b24');
  await dialog.getByRole('slider', { name: 'Corner radius' }).press('End');
  await apply.click();
  await expect(
    dialog.getByRole('radio', { name: 'Fjord', exact: true }),
  ).toBeChecked();
  const saved = await stored(page);
  expect(saved.customPalette).toEqual(personal);
  expect(saved.marketplacePalette).toEqual({
    ...market,
    dark: { canvas: '#081b24' },
    radius: 12,
  });
  await page.reload();
  await expect(page.locator('body')).toHaveCSS('--design-canvas', '#081b24');
  await expect(page.locator('body')).toHaveCSS('--design-radius', '12px');
});

test('a standard palette keeps its editor overrides through restart and restores its own defaults', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const dialog = await settings(page);
  await dialog.getByRole('radio', { name: 'Lagoon' }).check();
  const canvas = () =>
    page
      .locator('body')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--canvas'));
  const original = await canvas();
  await dialog.getByText('Fine-tune colors', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Editor', exact: true }).click();
  await dialog
    .getByRole('textbox', { name: 'Hex value for Editor background' })
    .fill('#fff6ed');
  await dialog
    .getByRole('textbox', { name: 'Hex value for Text cursor' })
    .fill('#762403');
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  expect(await canvas()).toEqual(original);
  await page.reload();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const tab = page.getByRole('tab', { name: 'Editor', exact: true });
  if (!(await tab.isVisible()))
    await page
      .locator('.office-quickbar')
      .getByRole('button', { name: 'Inspector', exact: true })
      .click();
  await tab.click();
  const code = page.locator('.source-code:visible');
  await expect(code).toHaveCSS('background-color', 'rgb(255, 246, 237)');
  await expect(code.locator('textarea')).toHaveCSS(
    'caret-color',
    'rgb(118, 36, 3)',
  );
  await settings(page);
  await dialog
    .getByRole('button', { name: 'Restore original palette' })
    .click();
  await dialog.getByRole('button', { name: 'Apply palette' }).click();
  await expect(dialog.getByRole('radio', { name: 'Lagoon' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(code).not.toHaveCSS('background-color', 'rgb(255, 246, 237)');
  expect((await stored(page)).presetEdits).toBeUndefined();
});
