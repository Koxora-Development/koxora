import { expect, test, type Page } from '@playwright/test';
import { activateOfficeMenu } from './office-menu-path';

const menu = (page: Page, name: string) =>
  page.getByRole('menu', { name, exact: true });
const item = (page: Page, name: string) =>
  menu(page, 'File').getByRole('menuitem', { name, exact: true });

test('File skips hidden formats when the project list is still loading', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: async (command: string) => {
            if (command === 'storage_status')
              return { directory: '/test/projects-v1', firstRun: false };
            if (command === 'project_list') return new Promise(() => {});
            if (command === 'appimage_integration') return { available: false };
            if (command === 'project_open_next') return null;
            throw 'storage';
          },
        },
      },
    });
  });
  await page.goto('/');
  await activateOfficeMenu(page, 'File');
  await expect(item(page, 'Import')).toBeDisabled();
  await expect(item(page, 'Export')).toBeDisabled();
  await expect(item(page, 'Settings…')).toBeFocused();
});

test('File keeps imports available on startup and exposes the four formats by keyboard', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'New project', exact: true }),
  ).toBeEnabled();
  await activateOfficeMenu(page, 'File');
  await expect(item(page, 'Export')).toBeDisabled();
  const trigger = item(page, 'Import');
  const imports = menu(page, 'Import');
  await expect(imports).toBeHidden();
  await trigger.press('ArrowRight');
  await expect(imports.getByRole('menuitem')).toHaveText([
    'Koxora project (.koxora)…',
    'draw.io / diagrams.net…',
    'Diagram from text…',
    'SQL schema…',
  ]);
  await expect(item(page, 'Koxora project (.koxora)…')).toBeFocused();
  await page.keyboard.press('End');
  await expect(item(page, 'SQL schema…')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(imports).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog', { name: 'Import .koxora' }),
  ).toBeVisible();
  await expect(menu(page, 'File')).toBeHidden();
});

test('File switches between formats without overlapping panels and keeps Save and Print at the top level', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await activateOfficeMenu(page, 'File');
  for (const key of ['S', 'P']) {
    await expect(
      menu(page, 'File').locator('[aria-keyshortcuts$="+' + key + '"]'),
    ).toBeEnabled();
  }
  const imports = menu(page, 'Import');
  const exports = menu(page, 'Export');
  const from = item(page, 'Import');
  const to = item(page, 'Export');
  if (isMobile) {
    await from.tap();
    await expect(imports).toBeVisible();
    await from.tap();
    await expect(imports).toBeHidden();
    await to.tap();
  } else {
    await from.click();
    await expect(imports).toBeVisible();
    await to.hover();
  }
  await expect(imports).toBeHidden();
  await expect(exports.getByRole('menuitem')).toHaveText([
    'Page image…',
    'HTML…',
    'Diagram structure…',
  ]);
  await to.press('ArrowRight');
  await expect(item(page, 'Page image…')).toBeFocused();
  // A compact menu can reposition under a stationary mouse after a key press.
  await from.dispatchEvent('pointerover', { pointerType: 'mouse' });
  await expect(item(page, 'Page image…')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(exports).toBeHidden();
  await expect(to).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page, 'File')).toBeHidden();
});
