import webManifest from '../../apps/studio-web/package.json' with { type: 'json' };
import { expect, test, type Page } from '@playwright/test';

type UpdateResult = 'available' | 'latest' | 'offline';
type NativeMode = 'direct' | 'apt' | 'flatpak' | 'unconfigured' | 'older';
type NativeHarness = {
  calls: { command: string; version?: unknown }[];
  checkResult: UpdateResult;
  deferCheck: boolean;
  finishCheck: () => void;
  failWrites: boolean;
  failInstall: boolean;
};

declare global {
  interface Window {
    updateTest: NativeHarness;
  }
}

async function desktop(
  page: Page,
  mode: NativeMode = 'direct',
  startup = false,
  checkResult: UpdateResult = 'available',
) {
  await page.addInitScript(
    ({ mode, startup, checkResult }) => {
      const records = new Map<string, string>();
      if (startup && !localStorage.getItem('koxora.preferences.v1'))
        localStorage.setItem(
          'koxora.preferences.v1',
          JSON.stringify({ checkForUpdatesOnStartup: true }),
        );
      window.updateTest = {
        calls: [],
        checkResult,
        deferCheck: false,
        finishCheck: () => {},
        failWrites: false,
        failInstall: false,
      };
      Object.assign(window, {
        __TAURI__: {
          core: {
            invoke: async (
              command: string,
              args: Record<string, unknown> = {},
            ) => {
              const harness = window.updateTest;
              if (command === 'storage_status')
                return { directory: '/test/projects-v1', firstRun: false };
              if (command === 'project_open_next') return null;
              if (command === 'appimage_integration')
                return { available: false };
              if (command === 'project_list') return [...records.keys()];
              if (command === 'project_read')
                return records.get(args.id as string) ?? null;
              if (command === 'project_write') {
                if (harness.failWrites) throw 'storage';
                if ((records.get(args.id as string) ?? null) !== args.expected)
                  throw 'conflict';
                records.set(args.id as string, args.value as string);
                harness.calls.push({ command });
                return;
              }
              if (command === 'desktop_update_status') {
                if (mode === 'older') throw new Error(command);
                return {
                  mode,
                  version: mode === 'flatpak' ? '1.2.3' : '0.1.0',
                };
              }
              if (command === 'desktop_update_check') {
                harness.calls.push({ command });
                if (harness.deferCheck)
                  await new Promise<void>((resolve) => {
                    harness.finishCheck = resolve;
                  });
                if (harness.checkResult === 'offline')
                  throw 'updateCheckFailed';
                return harness.checkResult === 'available'
                  ? { version: '0.2.0' }
                  : null;
              }
              if (command === 'desktop_update_install') {
                harness.calls.push({ command, version: args.version });
                if (harness.failInstall) throw 'updateInstallFailed';
                return;
              }
              throw new Error(command);
            },
          },
        },
      });
    },
    { mode, startup, checkResult },
  );
  await page.goto('/');
}

async function settings(page: Page, locale = 'en') {
  const name = locale === 'de' ? 'Einstellungen …' : 'Settings…';
  await page.getByRole('button', { name, exact: true }).click();
  return page.getByRole('dialog', { name, exact: true });
}

async function updates(page: Page, locale = 'en') {
  const dialog = await settings(page, locale);
  await dialog.getByRole('button', { name: 'Updates', exact: true }).click();
  return dialog;
}

for (const mode of ['browser', 'older'] as const) {
  test(`omits update settings in the ${mode} shell`, async ({ page }) => {
    if (mode === 'browser') await page.goto('/');
    else await desktop(page, mode, true);
    await expect(page.locator('.studio-version')).toHaveText(
      'v' + webManifest.version,
    );
    await expect(page).toHaveTitle(
      'Koxora Studio v' + webManifest.version + ' · Your local studio',
    );
    const dialog = await settings(page);
    await expect(
      dialog.getByRole('button', { name: 'Updates', exact: true }),
    ).toHaveCount(0);
  });
}

test('the header follows the installed Flatpak version offline, even with startup checks enabled', async ({
  page,
}) => {
  await desktop(page, 'flatpak', true);
  await expect(page.locator('.studio-version')).toBeVisible();
  await expect(page.locator('.studio-version')).toHaveText('v1.2.3');
  await expect(page).toHaveTitle('Koxora Studio v1.2.3 · Your local studio');
  await page.context().setOffline(true);
  const dialog = await settings(page);
  await dialog.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(page).toHaveTitle('Koxora Studio v1.2.3 · Dein lokales Studio');
  await page.getByRole('button', { name: 'Updates', exact: true }).click();
  await expect(page.getByText('Installierte Version 1.2.3')).toBeVisible();
  await expect(page.getByText(/Koxora-Paketquelle/)).toBeVisible();
  await expect(page.getByRole('dialog').locator('code')).toHaveText(
    'flatpak update app.koxora.studio',
  );
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);
});

for (const [mode, message] of [
  ['flatpak', 'Flatpak gets updates from the Koxora repository.'],
  ['apt', 'Use your system’s package manager to update Koxora.'],
  ['unconfigured', 'Update checks are unavailable in this build.'],
] as const) {
  test(`shows the installed version in ${mode} without contacting the updater`, async ({
    page,
  }) => {
    await desktop(page, mode, true);
    const dialog = await updates(page);
    const version = mode === 'flatpak' ? '1.2.3' : '0.1.0';
    await expect(
      dialog.getByText('Installed version ' + version),
    ).toBeVisible();
    await expect(dialog.getByText(message)).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Check for updates' }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);
  });
}

test('manual checks are local to settings and recover from offline errors', async ({
  page,
}) => {
  await desktop(page, 'direct', false, 'offline');
  const dialog = await updates(page);
  await expect(dialog.getByText('Installed version 0.1.0')).toBeVisible();
  await expect(
    dialog.getByRole('checkbox', { name: 'Check for updates at startup' }),
  ).not.toBeChecked();
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);
  const check = dialog.getByRole('button', {
    name: 'Check for updates',
    exact: true,
  });
  await page.evaluate(() => {
    window.updateTest.deferCheck = true;
  });
  await check.click();
  await expect(dialog.getByRole('status')).toHaveText('Checking for updates…');
  await expect(check).toBeDisabled();
  await page.evaluate(() => {
    window.updateTest.finishCheck();
    window.updateTest.deferCheck = false;
  });
  await expect(dialog.getByRole('alert')).toHaveText(
    'Could not check for updates. Please try again.',
  );
  await page.evaluate(() => {
    window.updateTest.checkResult = 'latest';
  });
  await check.click();
  await expect(dialog.getByRole('status')).toHaveText('Koxora is up to date.');
  await expect(
    dialog.getByRole('button', { name: 'Install and restart' }),
  ).toHaveCount(0);
});

test('a persisted startup opt-in discovers a release once and opens localized settings', async ({
  page,
}) => {
  await desktop(page);
  const english = await settings(page);
  await english.getByRole('combobox', { name: 'Language' }).selectOption('de');
  const dialog = page.getByRole('dialog', {
    name: 'Einstellungen …',
    exact: true,
  });
  await dialog.getByRole('button', { name: 'Updates', exact: true }).click();
  const startup = dialog.getByRole('checkbox', {
    name: 'Beim Start nach Updates suchen',
  });
  await startup.check();
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);
  await page.reload();

  await page.getByRole('button', { name: 'Update verfügbar' }).click();
  await expect(page.locator('.studio-version')).toHaveText('v0.1.0');
  await expect(dialog.getByText('Installierte Version 0.1.0')).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Installieren und neu starten' }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([
    { command: 'desktop_update_check' },
  ]);
  await startup.uncheck();
  await page.reload();
  await updates(page, 'de');
  await expect(startup).not.toBeChecked();
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);
});

test('an offline startup check leaves the editor and settings quiet', async ({
  page,
}) => {
  await desktop(page, 'direct', true, 'offline');
  const dialog = await updates(page);
  await expect
    .poll(() => page.evaluate(() => window.updateTest.calls))
    .toEqual([{ command: 'desktop_update_check' }]);
  await expect(
    dialog.getByRole('button', { name: 'Check for updates', exact: true }),
  ).toBeEnabled();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'Install and restart' }),
  ).toHaveCount(0);
});

test('installation awaits an explicit click and a successful project save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await desktop(page);
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = await updates(page);
  await dialog
    .getByRole('button', { name: 'Check for updates', exact: true })
    .click();
  await expect(dialog.getByText('Koxora 0.2.0 is available.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.evaluate(() => {
    window.updateTest.failWrites = true;
    window.updateTest.calls.length = 0;
  });
  const title = page.getByRole('textbox', { name: 'Project name' });
  await title.fill('Preserve this draft');
  await title.press('Tab');
  // Wait for the failed autosave before testing the separate install-time save.
  await expect(page.getByRole('alert')).toContainText('Local storage');
  await expect(title).toHaveValue('Preserve this draft');
  await page.getByRole('button', { name: 'Update available' }).click();
  const install = dialog.getByRole('button', { name: 'Install and restart' });
  await install.click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Could not save your open project. Resolve the save issue before installing the update.',
  );
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);

  await page.evaluate(() => {
    window.updateTest.failWrites = false;
    window.updateTest.failInstall = true;
  });
  await install.click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Could not install the update. Please try again.',
  );
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([
    { command: 'project_write' },
    { command: 'desktop_update_install', version: '0.2.0' },
  ]);

  await page.evaluate(() => {
    window.updateTest.failInstall = false;
  });
  await install.click();
  await expect(dialog.getByText('Restarting Koxora…')).toBeVisible();
  await expect(install).toBeDisabled();
});

test('leaving Appearance discards the palette preview without contacting desktop services', async ({
  page,
}) => {
  await desktop(page, 'direct', false);
  const dialog = await settings(page);
  await dialog.getByRole('button', { name: 'Appearance', exact: true }).click();
  await dialog.getByRole('radio', { name: 'Amber' }).check();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'amber');
  await dialog.getByRole('button', { name: 'Updates', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-palette', 'classic');
  await dialog.getByRole('button', { name: 'Appearance', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'Classic' })).toBeChecked();
  expect(await page.evaluate(() => window.updateTest.calls)).toEqual([]);
});
