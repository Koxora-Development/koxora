import { expect, test } from '@playwright/test';
// IPC contract only; Rust tests cover filesystem copying and commit semantics.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const records = new Map<string, string>();
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: async (
            command: string,
            args: Record<string, unknown> = {},
          ) => {
            if (command === 'project_open_next') return null;
            if (command === 'appimage_integration') return { available: false };
            if (command === 'storage_status')
              return {
                directory:
                  sessionStorage.getItem('location') ?? '/default/projects-v1',
                firstRun: !sessionStorage.getItem('location'),
                availableBytes: 512 * 1048576,
              };
            if (command === 'storage_keep') {
              sessionStorage.setItem('location', '/default/projects-v1');
              return;
            }
            if (command === 'storage_change') {
              if (sessionStorage.getItem('fail')) throw 'storage';
              sessionStorage.setItem('location', '/chosen/世界/projects-v1');
              return true;
            }
            if (command === 'storage_open') return;
            if (command === 'project_list') return [...records.keys()];
            if (command === 'project_read')
              return records.get(args.id as string) ?? null;
            if (command === 'project_write') {
              if ((records.get(args.id as string) ?? null) !== args.expected)
                throw 'conflict';
              records.set(args.id as string, args.value as string);
              return;
            }
            throw 'storage';
          },
        },
      },
    });
  });
});
test('the first desktop dialog distinguishes system language from an explicit choice', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'languages', { value: ['de-CH', 'en'] }),
  );
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('Einstellungen · Speicher');
  const language = dialog.getByLabel('Sprache', { exact: true });
  await expect(language).toHaveValue('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await language.selectOption('en');
  await page.reload();
  await expect(dialog).toHaveAccessibleName('Settings · Storage');
  const english = dialog.getByLabel('Language', { exact: true });
  await expect(english).toHaveValue('en');
  await english.selectOption('system');
  await expect(language).toHaveValue('system');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('first run chooses storage before project discovery and is remembered offline in EN/DE', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByRole('dialog')).toContainText('/default/projects-v1');
  await expect(page.getByRole('dialog')).toContainText('512 MiB');
  await expect(
    page.getByRole('button', { name: 'New project', exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await page
    .getByRole('button', { name: 'Speicherort ändern …', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Neues Projekt', exact: true })
    .click();
  await expect(page.locator('.save-status')).toContainText('gespeichert');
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
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Einstellungen …', exact: true })
    .click();
  const settings = page.getByRole('dialog', {
    name: 'Einstellungen …',
    exact: true,
  });
  await expect(
    settings.getByRole('button', { name: 'Dateien öffnen', exact: true }),
  ).toHaveCount(0);
  await settings
    .getByRole('button', { name: 'Projektspeicher', exact: true })
    .click();
  const storage = settings.getByRole('region', {
    name: 'Projektspeicher',
    exact: true,
  });
  await expect(storage).toHaveCount(1);
  await expect(
    settings.getByRole('heading', { name: 'Projektspeicher', exact: true }),
  ).toHaveCount(1);
  await expect(storage).toContainText('/chosen/世界/projects-v1');
});
test('migration failure preserves session and successful switch resets workspace before reopen', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Keep default and continue' }).click();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings…', exact: true });
  await expect(
    settings.getByRole('button', { name: 'File opening', exact: true }),
  ).toHaveCount(0);
  await settings
    .getByRole('button', { name: 'Project storage', exact: true })
    .click();
  const storage = settings.getByRole('region', {
    name: 'Project storage',
    exact: true,
  });
  await expect(storage).toHaveCount(1);
  await expect(
    settings.getByRole('heading', { name: 'Project storage', exact: true }),
  ).toHaveCount(1);
  await page.evaluate(() => sessionStorage.setItem('fail', '1'));
  await storage
    .getByRole('button', { name: 'Change location…', exact: true })
    .click();
  await expect(storage.getByRole('alert')).toBeVisible();
  await expect(page.locator('.workspace-header h1')).toHaveText(
    'Untitled project',
  );
  await page.evaluate(() => sessionStorage.removeItem('fail'));
  await storage
    .getByRole('button', { name: 'Change location…', exact: true })
    .click();
  await expect(storage).toContainText('/chosen/世界/projects-v1');
  await settings.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.workspace-header')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});
