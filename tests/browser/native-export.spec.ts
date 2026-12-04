import { expect, test } from '@playwright/test';
import { importProject } from '../../packages/project/src/index';

type NativeTest = {
  calls: {
    command: 'project_export' | 'diagram_export';
    suggestedName: string;
    bytes: number[];
    labels: Record<string, string>;
    format?: 'svg' | 'png' | 'jpeg';
  }[];
  finish: (value: string | null, failure?: boolean) => void;
};
declare global {
  interface Window {
    nativeTest: NativeTest;
  }
}
// The browser harness verifies the shared UI/IPC contract, not an OS dialog.
// Native filesystem semantics are exercised separately by Rust tests.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const records = new Map<string, string>();
    window.nativeTest = { calls: [], finish: () => {} };
    Object.assign(window, {
      __TAURI__: {
        core: {
          invoke: async (
            command: string,
            args: Record<string, unknown> = {},
          ) => {
            if (command === 'appimage_integration') return { available: false };
            if (command === 'storage_status')
              return { directory: '/test/projects-v1', firstRun: false };
            if (command === 'project_open_next') return null;
            if (command === 'project_list') return [...records.keys()];
            if (command === 'project_read')
              return records.get(args.id as string) ?? null;
            if (command === 'project_write') {
              if ((records.get(args.id as string) ?? null) !== args.expected)
                throw 'conflict';
              records.set(args.id as string, args.value as string);
              return;
            }
            if (command === 'project_export' || command === 'diagram_export') {
              window.nativeTest.calls.push({
                ...(args as Omit<NativeTest['calls'][number], 'command'>),
                command,
              });
              return new Promise((resolve, reject) => {
                window.nativeTest.finish = (value, failure) =>
                  failure ? reject(value) : resolve(value);
              });
            }
            throw 'storage';
          },
        },
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
});

test('Save As awaits the native choice, cancellation is explicit and the project remains saved', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Save as…', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Save as…', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.save-status')).toHaveText(
    'Preparing project export…',
  );
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(1);
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(page.locator('.notification[role="status"]')).toHaveText(
    'Export cancelled. No file was written.',
  );
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Untitled project',
  );
  await expect(
    page.getByRole('button', { name: 'Save as…', exact: true }),
  ).toBeEnabled();
});

test('Save As carries complete project bytes and localized labels without a success banner', async ({
  page,
}) => {
  await page
    .getByRole('textbox', { name: 'Project name' })
    .fill('Roadmap 世界');
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings…', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Language', exact: true })
    .selectOption('de');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Schließen', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Speichern unter…', exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(1);
  const call = await page.evaluate(() => window.nativeTest.calls[0]);
  expect(call.suggestedName).toBe('Roadmap 世界');
  expect(call.labels.title).toBe('Projekt speichern unter');
  expect(call.labels.overwrite).toBe('Datei ersetzen');
  expect(Object.hasOwn(call, 'path')).toBe(false);
  expect((await importProject(new Uint8Array(call.bytes))).manifest.title).toBe(
    'Roadmap 世界',
  );
  await page.evaluate(() => window.nativeTest.finish('/chosen/Roadmap.koxora'));
  await expect(page.locator('.save-status')).toHaveText(
    'Auf diesem Gerät gespeichert',
  );
  await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Projektname' })).toHaveValue(
    'Roadmap 世界',
  );
});

test('native page exports close quietly after saving and keep cancellation and errors visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.locator('.interactive-canvas').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    1,
  );
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');

  const openDialog = async () => {
    await page
      .getByRole('menubar')
      .getByRole('menuitem', { name: 'File', exact: true })
      .press('Enter');
    await page
      .getByRole('menu', { name: 'File', exact: true })
      .getByRole('menuitem', { name: 'Export page image…', exact: true })
      .press('Enter');
  };
  const dialog = page.getByRole('dialog', { name: 'Export page image' });
  const exportImage = dialog.getByRole('button', {
    name: 'Export image',
    exact: true,
  });
  let calls = 0;
  const startExport = async () => {
    await exportImage.click();
    calls += 1;
    await expect
      .poll(() => page.evaluate(() => window.nativeTest.calls.length))
      .toBe(calls);
  };

  await openDialog();
  await startExport();
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(dialog.getByRole('status')).toHaveText(
    'Export cancelled. No file was written.',
  );

  await startExport();
  await page.evaluate(() => window.nativeTest.finish('storage', true));
  await expect(dialog.getByRole('alert')).toHaveText(
    'The image could not be saved. Try again or choose a different location.',
  );

  for (const format of ['svg', 'png', 'jpeg'] as const) {
    if (format !== 'svg') await openDialog();
    await dialog
      .getByRole('combobox', { name: 'File format' })
      .selectOption(format);
    await startExport();
    const call = await page.evaluate(() => window.nativeTest.calls.at(-1)!);
    expect(call.command).toBe('diagram_export');
    expect(call.format).toBe(format);
    expect(call.bytes.length).toBeGreaterThan(0);
    expect(call.labels.overwrite).toBe('Replace file');
    if (format === 'jpeg') {
      expect(call.labels.filter).toBe('JPEG image (.jpg)');
      expect(call.bytes.slice(0, 2)).toEqual([0xff, 0xd8]);
      expect(call.bytes.slice(-2)).toEqual([0xff, 0xd9]);
    }
    await page.evaluate(
      (extension) => window.nativeTest.finish(`/chosen/Page.${extension}`),
      format === 'jpeg' ? 'jpg' : format,
    );
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.save-status')).toHaveText(
      'Saved on this device',
    );
    await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
  }
});

test('native export failures remain visible and retry preserves the active project', async ({
  page,
}) => {
  for (const failure of ['storage', 'conflict']) {
    await page.getByRole('button', { name: 'Save as…', exact: true }).click();
    await expect(page.locator('.save-status')).toHaveText(
      'Preparing project export…',
    );
    await page.evaluate(
      (failure) => window.nativeTest.finish(failure, true),
      failure,
    );
    await expect(page.getByRole('alert')).toContainText(
      failure === 'storage' ? 'Local storage' : 'changed elsewhere',
    );
    await expect(
      page.getByRole('textbox', { name: 'Project name' }),
    ).toHaveValue('Untitled project');
    await expect(
      page.getByRole('button', { name: 'Save as…', exact: true }),
    ).toBeEnabled();
  }
});
