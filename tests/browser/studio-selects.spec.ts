import { expect, test, type Page } from '@playwright/test';

async function settings(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  return page.getByRole('dialog');
}

test('the open list follows the preview palette, accepts a pointer choice and cancels independently of Settings', async ({
  page,
  isMobile,
}) => {
  const dialog = await settings(page);
  await dialog.getByRole('button', { name: 'Appearance', exact: true }).click();
  await dialog.getByRole('radio', { name: 'Rose', exact: true }).check();
  const field = dialog.getByRole('combobox', { name: 'Appearance' });
  const list = dialog.getByRole('listbox', { name: 'Appearance' });
  if (isMobile) await field.tap();
  else await field.click();
  await expect(list).toBeFocused();
  await expect(field).toHaveAttribute('aria-expanded', 'true');
  await expect(field).toHaveAttribute(
    'aria-controls',
    (await list.getAttribute('id'))!,
  );
  const selected = list.getByRole('option', { selected: true });
  await expect(selected).toHaveText('System default');
  if (isMobile)
    expect((await selected.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const colors = await field.evaluate((field) => {
    const css = getComputedStyle(field);
    return { surface: css.backgroundColor, accent: css.borderTopColor };
  });
  await expect(list).toHaveCSS('background-color', colors.surface);
  await expect(selected).toHaveCSS('color', colors.accent);
  const dark = list.getByRole('option', { name: 'Dark', exact: true });
  if (isMobile) await dark.tap();
  else await dark.click();
  await expect(field).toHaveValue('dark');
  await expect(field).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await field.press('Alt+ArrowDown');
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('dark');
  await expect(dialog).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'rose');
});

test('a zoomed language list scrolls within the viewport, supports typeahead and tabs from its field', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  const dialog = await settings(page);
  const scale = dialog.getByRole('combobox', { name: 'Interface scale' });
  await scale.selectOption('200');
  const field = dialog.getByRole('combobox', { name: 'Language' });
  const list = dialog.getByRole('listbox', { name: 'Language' });
  await field.press('Space');
  await expect(list).toBeInViewport({ ratio: 0.99 });
  await expect(list).toHaveCSS('font-size', '26px');
  await page.keyboard.press('End');
  await expect(list.getByRole('option').last()).toBeInViewport({ ratio: 0.99 });
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('Home');
  await expect(list.getByRole('option').first()).toBeInViewport({
    ratio: 0.99,
  });
  await page.keyboard.press('Tab');
  await expect(list).toHaveCount(0);
  await expect(scale).toBeFocused();
  await field.press('ArrowDown');
  await page.keyboard.type('de');
  const german = list.getByRole('option', { name: 'Deutsch' });
  await expect(list).toHaveAttribute(
    'aria-activedescendant',
    (await german.getAttribute('id'))!,
  );
  await expect(field).toHaveValue('system');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('combobox', { name: 'Sprache' })).toHaveValue(
    'de',
  );
});

test('Properties keeps disabled formatting and grouped page destinations in the dock', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const rectangle = page.locator('[data-library-kind="rectangle"]');
  const canvas = page.locator('.interactive-canvas');
  await rectangle.click();
  await canvas.click({ position: { x: 130, y: 130 } });
  await rectangle.click();
  await canvas.click();
  await expect(page.locator('[data-node-id]')).toHaveCount(2);
  const selection = await canvas.getAttribute('data-selection');
  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+c');
  const properties = page.getByRole('region', { name: 'Element properties' });
  await properties.getByRole('tab', { name: 'Text', exact: true }).click();
  const align = properties
    .getByRole('combobox', { name: 'Text alignment' })
    .first();
  await expect(align).toHaveCSS('appearance', 'none');
  await align.click();
  const list = page.getByRole('listbox', { name: 'Text alignment' });
  for (const key of [
    'ControlOrMeta+d',
    'ControlOrMeta+v',
    'ControlOrMeta+z',
    'ControlOrMeta+a',
    'Delete',
  ]) {
    await page.keyboard.press(key);
    await expect(list).toBeFocused();
    await expect(page.locator('[data-node-id]')).toHaveCount(2);
    await expect(canvas).toHaveAttribute('data-selection', selection!);
  }
  const mixed = list.getByRole('option', { name: 'Mixed' });
  await expect(mixed).toBeDisabled();
  await mixed.click({ force: true });
  await expect(list).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(align).toHaveValue('left');
  await expect(align).toBeFocused();
  await properties.getByRole('tab', { name: 'Links', exact: true }).click();
  const type = properties.getByRole('combobox', { name: 'Link type' });
  await expect(type).toHaveCSS('appearance', 'none');
  await type.click();
  await page
    .getByRole('listbox')
    .getByRole('option', { name: 'Page in this project' })
    .click();
  await expect(type).toHaveValue('page');
  const destination = properties.getByRole('combobox', {
    name: 'Destination page',
  });
  await destination.click();
  const group = page
    .getByRole('listbox')
    .getByRole('group', { name: 'Untitled project' });
  await expect(group.getByRole('option', { selected: true })).toBeVisible();
  await type.click();
  await expect(page.getByRole('listbox')).toHaveCount(1);
  await expect(page.getByRole('listbox')).toHaveAccessibleName('Link type');
  await properties.getByRole('tab', { name: 'Format', exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('Escape dismisses the inner list before the connection options popover', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.locator('[data-ribbon-tab="connections"]').click();
  await page.locator('[data-connection-options]').click();
  const field = page.getByRole('combobox', { name: 'Line / arrow style' });
  await field.click();
  const list = page.getByRole('listbox', { name: 'Line / arrow style' });
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(field).toBeFocused();
  await field.press('Enter');
  await list.getByRole('option').last().click();
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-connection-options]')).toBeFocused();
});

test('forced colors switches back to the native picker', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Forced colors emulation is checked with Chromium.',
  );
  const dialog = await settings(page);
  const field = dialog.getByRole('combobox', { name: 'Language' });
  await field.click();
  await expect(dialog.getByRole('listbox')).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(dialog.getByRole('listbox')).toHaveCount(0);
  await expect(field).not.toHaveCSS('appearance', 'none');
  await field.selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});
