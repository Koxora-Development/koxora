import { expect, test } from '@playwright/test';
import { importProject } from '../../packages/project/src/index';
import { confirm, open } from './drawio-helpers';
import { activateOfficeMenu } from './office-menu-path';

type NativeTest = {
  calls: {
    command: 'project_export' | 'diagram_export' | 'dataset_export';
    suggestedName: string;
    bytes: number[];
    labels: Record<string, string>;
    format?: 'svg' | 'png' | 'jpeg' | 'pdf' | 'pagejson' | 'drawioreport';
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
            if (
              command === 'desktop_update_status' &&
              sessionStorage.getItem('mockFlatpak')
            )
              return { mode: 'flatpak', version: '0.4.0' };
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
            if (
              command === 'project_export' ||
              command === 'diagram_export' ||
              command === 'dataset_export'
            ) {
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

test('the save shortcut opens native Save As and cancellation leaves the project saved', async ({
  page,
}) => {
  await page.getByRole('textbox', { name: 'Project name' }).focus();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(
    page.getByRole('button', { name: 'Save as…', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.save-status')).toHaveText(
    'Preparing project export…',
  );
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(1);
  expect(await page.evaluate(() => window.nativeTest.calls[0].command)).toBe(
    'project_export',
  );
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(
    page.getByText('Saved on this device', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.notification')).toHaveCount(0);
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
  await activateOfficeMenu(page, 'Datei', 'Speichern unter…');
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

test('native draw.io report cancellation, failure and retry preserve the preview and active project', async ({
  page,
}) => {
  const dialog = await open(page);
  const file = dialog.getByLabel('Local file', { exact: true });
  await file.setInputFiles('docs/examples/conversion-review.drawio');
  const find = dialog.getByRole('searchbox');
  await find.fill('Köln');
  const locate = dialog.locator('.drawio-locate');
  await locate.press('Enter');
  const save = dialog.getByRole('button', { name: 'Save report (.txt)' });
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  const append = dialog.getByRole('button', { name: /Append all pages to / });
  const start = async (count: number) => {
    await save.press('Enter');
    await expect
      .poll(() => page.evaluate(() => window.nativeTest.calls.length))
      .toBe(count);
    await expect(save).toBeDisabled();
    await expect(file).toBeDisabled();
    await expect(cancel).toBeDisabled();
    await expect(confirm(page)).toBeDisabled();
    await expect(append).toBeDisabled();
  };
  await start(1);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => window.nativeTest.calls.length)).toBe(1);
  const call = await page.evaluate(() => window.nativeTest.calls[0]);
  expect(call).toMatchObject({
    command: 'diagram_export',
    format: 'drawioreport',
    suggestedName: 'drawio-report',
    labels: {
      title: 'Save report (.txt)',
      filter: 'draw.io conversion report (.txt)',
      overwriteMessage: 'Replace the existing file with the conversion report?',
    },
  });
  expect(Object.hasOwn(call, 'path')).toBe(false);
  const report = Buffer.from(call.bytes).toString('utf8');
  expect(report).toMatch(/^Koxora Studio \| draw\.io \| 1\n/);
  expect(report).toContain('2 / 2 · "Annex"');
  expect(report).not.toContain('Köln Office');
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(save).toBeEnabled();
  await expect(save).toBeFocused();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await start(2);
  await page.evaluate(() => window.nativeTest.finish('storage', true));
  await expect(dialog.getByRole('alert')).toHaveText(
    'Could not save the file. Try another location.',
  );
  await expect(save).toBeFocused();
  await start(3);
  expect(await page.evaluate(() => window.nativeTest.calls[2].bytes)).toEqual(
    call.bytes,
  );
  await page.evaluate(() => window.nativeTest.finish('/chosen/report.txt'));
  await expect(save).toBeEnabled();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(find).toHaveValue('Köln');
  await expect(locate).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('rect.source-highlight')).toHaveCount(1);
  await expect(append).toBeEnabled();
  await cancel.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
    'Untitled project',
  );
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});

test('native page exports cancel quietly and keep save errors visible', async ({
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

  const openDialog = () =>
    activateOfficeMenu(page, 'File', 'Export', 'Page image…');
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
      .poll(() => page.evaluate(() => window.nativeTest.calls.length), {
        timeout: 15_000, // The first PNG also waits for fonts and rasterisation.
      })
      .toBe(calls);
  };

  await openDialog();
  const fileFormat = dialog.getByRole('combobox', { name: 'File format' });
  await fileFormat.selectOption('png');
  await startExport();
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(exportImage).toBeEnabled();
  await expect(exportImage).toBeFocused();
  await expect(dialog).toBeVisible();
  await expect(fileFormat).toHaveValue('png');
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await startExport();
  await page.evaluate(() => window.nativeTest.finish('storage', true));
  await expect(dialog.getByRole('alert')).toHaveText(
    'The image could not be saved. Try again or choose a different location.',
  );

  for (const format of ['svg', 'png', 'jpeg'] as const) {
    if (format !== 'svg') await openDialog();
    await fileFormat.selectOption(format);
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
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await expect(page.locator('body')).toBeFocused();
  for (const [attempt, failure] of ['storage', 'conflict'].entries()) {
    if (failure === 'storage')
      await page.keyboard.press('ControlOrMeta+Shift+s');
    else
      await page.getByRole('button', { name: 'Save as…', exact: true }).click();
    await expect(page.locator('.save-status')).toHaveText(
      'Preparing project export…',
    );
    // The status appears before the archive is ready and the new dialog has
    // replaced the previous attempt's finish callback.
    await expect
      .poll(() => page.evaluate(() => window.nativeTest.calls.length))
      .toBe(attempt + 1);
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

test('native PDF uses the shared save dialog and retains the print choices after cancellation', async ({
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

  await activateOfficeMenu(page, 'File', 'Print…');
  const dialog = page.getByRole('dialog', { name: 'Print', exact: true });
  const paper = dialog.getByRole('combobox', { name: 'Paper size' });
  const orientation = dialog.getByRole('combobox', { name: 'Orientation' });
  const confirm = dialog.getByRole('button', {
    name: 'Save as PDF',
    exact: true,
  });
  await paper.selectOption('letter');
  await orientation.selectOption('landscape');
  await expect(dialog.getByRole('img')).toBeVisible();
  await confirm.click();
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(1);
  const first = await page.evaluate(() => window.nativeTest.calls[0]);
  expect(first).toMatchObject({
    command: 'diagram_export',
    format: 'pdf',
    labels: { filter: 'PDF document (.pdf)', overwrite: 'Replace file' },
  });
  const pdf = Buffer.from(first.bytes).toString('latin1');
  expect(pdf).toMatch(/^%PDF-/);
  expect(pdf).toMatch(/\/MediaBox \[0 0 792\.? 612\.?\]/);
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(confirm).toBeFocused();
  await expect(paper).toHaveValue('letter');
  await expect(orientation).toHaveValue('landscape');
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await confirm.click();
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(2);
  expect(await page.evaluate(() => window.nativeTest.calls[1].format)).toBe(
    'pdf',
  );
  await page.evaluate(() => window.nativeTest.finish('/chosen/workbook.pdf'));
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
});

test('native dataset export retries after cancellation and sends the selected CSV', async ({
  page,
}) => {
  await activateOfficeMenu(page, 'Data', 'Import dataset…');
  const data = page.getByRole('dialog', { name: 'Project data', exact: true });
  await data.getByLabel('Dataset file', { exact: true }).setInputFiles({
    name: 'results.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('City,Count\nMünchen,-4'),
  });
  await data
    .getByRole('button', { name: 'Import dataset', exact: true })
    .click();
  await data.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');

  await activateOfficeMenu(page, 'Data', 'Export dataset as CSV…');
  const dialog = page.getByRole('dialog', {
    name: 'Export dataset',
    exact: true,
  });
  const exportCsv = dialog.getByRole('button', {
    name: 'Export CSV',
    exact: true,
  });
  await exportCsv.click();
  await expect(exportCsv).toBeDisabled();
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(1);
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(exportCsv).toBeEnabled();
  await expect(exportCsv).toBeFocused();
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('combobox', { name: 'Dataset' }).locator('option:checked'),
  ).toHaveText('results');
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await exportCsv.click();
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(2);
  const call = await page.evaluate(() => window.nativeTest.calls.at(-1)!);
  expect(call.command).toBe('dataset_export');
  expect(call.suggestedName).toBe('results');
  expect(call.labels).toMatchObject({
    title: 'Export dataset',
    overwrite: 'Replace file',
  });
  expect(Object.hasOwn(call, 'path')).toBe(false);
  expect(Buffer.from(call.bytes).toString('utf8')).toBe(
    '\ufeff"City","Count"\r\n"München","-4"\r\n',
  );
  await page.evaluate(() => window.nativeTest.finish('/chosen/results.csv'));
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
});

test('Flatpak imports Marketplace files offline and exports local templates through the native dialog', async ({
  page,
}) => {
  const remote: string[] = [];
  await page.route('https://koxora.app/**', async (route) => {
    remote.push(route.request().url());
    await route.abort();
  });
  await page.evaluate(() => sessionStorage.setItem('mockFlatpak', 'true'));
  await page.reload();
  await activateOfficeMenu(page, 'File', 'Marketplace');
  await expect(page.locator('.market-status')).toContainText('Flatpak');
  await page.getByRole('button', { name: 'Languages', exact: true }).click();
  // The categories are interactive while the local template list is loading.
  const picker = page.locator('.market-browser input[type=file]');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles('docs/examples/language-pack.fr-CA.json');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Install' })
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA');
  await page.getByRole('button', { name: 'Remove Français (Canada)' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove', exact: true })
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(
    'tests/assets/marketplace/office-1-en.template.koxora',
  );
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save template' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Installed', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Project templates', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /Export template/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Export template' })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.nativeTest.calls.length))
    .toBe(1);
  const next = await page.evaluate(() => window.nativeTest.calls[0]);
  expect(next.command).toBe('project_export');
  expect(next.suggestedName).toBe('Office network.template');
  expect(
    (await importProject(new Uint8Array(next.bytes))).documents[0].pages[0]
      .nodes,
  ).toHaveLength(5);
  await page.evaluate(() => window.nativeTest.finish(null));
  expect(remote).toEqual([]);
});

test('Linux source shortcuts use the field history and page JSON uses the native export dialog', async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'platform', {
      value: 'Linux x86_64',
      configurable: true,
    }),
  );
  const editor = page.getByRole('tab', { name: 'Editor', exact: true });
  if (!(await editor.isVisible()))
    await page
      .locator('.office-quickbar')
      .getByRole('button', { name: 'Inspector', exact: true })
      .click();
  await editor.click();
  const input = page.getByRole('textbox', { name: 'Page code' });
  const text = await input.inputValue();
  for (const [scale, offset] of [
    [1, 3],
    [1.25, 3],
    [1.5, 4],
    [1.75, 5],
    [2, 5],
  ]) {
    const shift = await input.evaluate((field, value) => {
      const root = field.closest<HTMLElement>('.source-code')!;
      root.style.setProperty('--ui-scale', String(value));
      const css = getComputedStyle(field);
      return (parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)) / 2;
    }, scale);
    expect(shift).toBeCloseTo(offset, 1);
  }
  await input.evaluate((field) =>
    field
      .closest<HTMLElement>('.source-code')!
      .style.removeProperty('--ui-scale'),
  );
  await input.focus();
  await input.press('Control+Home');
  await page.keyboard.insertText('broken');
  await input.press('Control+z');
  await expect(input).toHaveValue(text);
  await input.press('Control+y');
  await expect(input).toHaveValue('broken' + text);
  const button = page.getByRole('button', { name: 'Export JSON' });
  await expect(button).toBeDisabled();
  await input.press('Control+z');
  await button.click();
  const call = await page.evaluate(() => window.nativeTest.calls[0]);
  expect(call).toMatchObject({ command: 'diagram_export', format: 'pagejson' });
  expect(new TextDecoder().decode(new Uint8Array(call.bytes))).toBe(text);
  await page.evaluate(() => window.nativeTest.finish(null));
  await expect(button).toBeEnabled();
  await expect(input).toHaveValue(text);
});
