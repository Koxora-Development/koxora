import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  applyEdit,
  applyWorkbook,
  selectPage,
} from '../../packages/editor-core/src/index';
import { createProject, exportProject } from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

const en = JSON.parse(
  readFileSync(
    new URL('../../packages/i18n/src/locales/en.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string>;

const now = '2026-12-11T12:00:00.000Z';
const id = () => crypto.randomUUID();
const firstPageTitle = 'Print layout';
const secondPageTitle = 'Second sheet';
const blankPageTitle = 'Blank sheet';
const lastPageTitle = 'Last sheet';
const lastDrawing = 'Last drawing';
const pointsPerMillimeter = 72 / 25.4;

function fixture(includeAdditionalSheets = false) {
  let project = createProject(firstPageTitle, id, now);
  const documentId = project.documents[0].id;
  const additionalTitles = includeAdditionalSheets
    ? [secondPageTitle, blankPageTitle, lastPageTitle]
    : [secondPageTitle];
  for (const title of additionalTitles)
    project = applyWorkbook(
      project,
      { type: 'newPage', documentId, title },
      id,
      now,
    );
  const [first, second, , last] = project.documents[0].pages;
  for (const [page, x, y, label] of [
    [first, -660, -160, 'Left boundary'],
    [first, 480, 100, 'Right boundary'],
    [first, -90, -50, 'Origin'],
    [second, 20, 20, 'Second drawing'],
    ...(last ? ([[last, 40, 20, lastDrawing]] as const) : []),
  ] as const) {
    project = applyEdit(
      project,
      documentId,
      page.id,
      {
        type: 'insert',
        id: id(),
        kind: 'rectangle',
        layerId: page.layers[0].id,
        position: { x, y },
        geometry: { x, y, width: 180, height: 100, rotation: 0 },
        text: label,
      },
      now,
    );
  }
  return selectPage(project, documentId, first.id);
}

async function openFixture(page: Page, project = fixture()) {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora')
    .setInputFiles({
      name: 'print.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText(en['project.saved']);
}

async function openPrintDialog(page: Page) {
  await activateOfficeMenu(page, 'File');
  const menu = page.getByRole('menu', { name: 'File', exact: true });
  await expect(menu.getByRole('menuitem', { name: /PDF/i })).toHaveCount(0);
  await menu
    .getByRole('menuitem', { name: en['pdfExport.printMenu'], exact: true })
    .press('Enter');
  const dialog = page.getByRole('dialog', {
    name: en['pdfExport.printTitle'],
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

function svgSource(uri: string | null) {
  if (!uri?.startsWith('data:image/svg+xml')) return '';
  const comma = uri.indexOf(',');
  if (comma < 0) return '';
  const payload = uri.slice(comma + 1);
  return uri.slice(0, comma).endsWith(';base64')
    ? Buffer.from(payload, 'base64').toString('utf8')
    : decodeURIComponent(payload);
}

function pdfPages(bytes: Buffer) {
  const source = bytes.toString('latin1');
  expect(source).toMatch(/^%PDF-/);
  const pages = Array.from(
    source.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g),
    ([, dimensions]) => dimensions.trim().split(/\s+/).map(Number),
  );
  expect(Number(/\/Count\s+(\d+)/.exec(source)?.[1])).toBe(pages.length);
  return pages;
}

async function downloadPdf(page: Page, dialog: Locator) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog
      .getByRole('button', { name: en['pdfExport.confirm'], exact: true })
      .click(),
  ]);
  return pdfPages(readFileSync((await download.path())!));
}

test('loading the print preview keeps Save as PDF under the pointer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openFixture(page);
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  const dialog = await openPrintDialog(page);
  await expect(dialog.getByText(en['pdfExport.previewWorking'])).toBeVisible();
  const save = dialog.getByRole('button', {
    name: en['pdfExport.confirm'],
    exact: true,
  });
  const button = (await save.boundingBox())!;
  await page.mouse.move(
    button.x + button.width / 2,
    button.y + button.height / 2,
  );
  await page.mouse.down();
  await page.clock.resume();
  await expect(dialog.getByRole('img', { name: firstPageTitle })).toBeVisible();
  expect(await save.boundingBox()).toEqual(button);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.mouse.up(),
  ]);
  expect(pdfPages(readFileSync((await download.path())!))).toHaveLength(1);
});

test('exports A2 directly and previews the clipped coordinates on an A6 sheet', async ({
  page,
}) => {
  await openFixture(page);
  let dialog = await openPrintDialog(page);
  const preview = () =>
    dialog.getByRole('checkbox', {
      name: en['pdfExport.preview'],
      exact: true,
    });
  const paper = () =>
    dialog.getByRole('combobox', { name: en['pdfExport.paper'], exact: true });
  const image = () =>
    dialog.getByRole('img', { name: firstPageTitle, exact: true });
  await expect(preview()).toBeChecked();
  await expect(image()).toBeVisible();
  await preview().uncheck();
  await expect(image()).toHaveCount(0);
  await paper().selectOption('a2');
  expect(await downloadPdf(page, dialog)).toEqual([
    [
      0,
      0,
      expect.closeTo(420 * pointsPerMillimeter, 2),
      expect.closeTo(594 * pointsPerMillimeter, 2),
    ],
  ]);

  dialog = await openPrintDialog(page);
  await expect(preview()).toBeChecked();
  await paper().selectOption('a6');
  await dialog
    .getByRole('combobox', { name: en['pdfExport.orientation'], exact: true })
    .selectOption('landscape');
  await dialog
    .getByRole('spinbutton', { name: en['pdfExport.margin'], exact: true })
    .fill('24');
  await dialog
    .getByRole('combobox', { name: en['pdfExport.scale'], exact: true })
    .selectOption('actual');
  await expect(image()).toBeVisible();
  await expect(
    dialog.getByText(en['pdfExport.previewClipped'], { exact: true }),
  ).toBeVisible();
  expect(svgSource(await image().getAttribute('src'))).not.toContain(
    'data-print-coordinates',
  );
  await dialog
    .getByRole('checkbox', { name: en['pdfExport.coordinates'], exact: true })
    .check();
  await expect
    .poll(async () => svgSource(await image().getAttribute('src')))
    .toMatch(/data-print-coordinates="true"[\s\S]*>X<\/text>[\s\S]*>Y<\/text>/);
  expect(await downloadPdf(page, dialog)).toEqual([
    [
      0,
      0,
      expect.closeTo(148 * pointsPerMillimeter, 2),
      expect.closeTo(105 * pointsPerMillimeter, 2),
    ],
  ]);
});

type PrintCall = {
  native: boolean;
  sheets: { uri: string; decoded: boolean }[];
};

declare global {
  interface Window {
    printTestCalls: PrintCall[];
  }
}

async function mockPrint(page: Page, native = false) {
  await page.addInitScript((native) => {
    window.printTestCalls = [];
    function capture(native: boolean) {
      const sheets = Array.from(
        document.querySelectorAll<HTMLImageElement>(
          'body > .studio-print-document .studio-print-sheet > img',
        ),
        (image) => ({
          uri: image.src,
          decoded: image.complete && image.naturalWidth > 0,
        }),
      );
      window.printTestCalls.push({ native, sheets });
    }
    window.print = () => capture(false);
    if (!native) return;

    const records = new Map<string, string>();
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
            if (command === 'studio_print') return capture(true);
            throw 'storage';
          },
        },
      },
    });
  }, native);
}

test('previews, prints and saves selected sheets in document order', async ({
  page,
}) => {
  await mockPrint(page);
  await openFixture(page, fixture(true));
  const dialog = await openPrintDialog(page);
  await dialog
    .getByRole('combobox', { name: en['pdfExport.scope'], exact: true })
    .selectOption('selection');
  const sheets = dialog.getByRole('group', {
    name: en['pdfExport.selectedPages'],
    exact: true,
  });
  const sheet = (number: number, title: string) =>
    sheets.getByRole('checkbox', { name: `${number}. ${title}`, exact: true });
  const print = dialog.getByRole('button', {
    name: en['pdfExport.printConfirm'],
    exact: true,
  });
  const save = dialog.getByRole('button', {
    name: en['pdfExport.confirm'],
    exact: true,
  });
  await expect(sheet(1, firstPageTitle)).toBeChecked();
  await sheet(1, firstPageTitle).uncheck();
  await expect(dialog.getByText(en['pdfExport.selectionEmpty'])).toBeVisible();
  await expect(print).toBeDisabled();
  await expect(save).toBeDisabled();

  await sheet(4, lastPageTitle).check();
  await sheet(3, blankPageTitle).check();
  await sheet(1, firstPageTitle).check();
  await expect(sheet(2, secondPageTitle)).not.toBeChecked();
  const next = dialog.getByRole('button', {
    name: en['pdfExport.nextPage'],
    exact: true,
  });
  for (const [index, title] of [
    firstPageTitle,
    blankPageTitle,
    lastPageTitle,
  ].entries()) {
    if (index > 0) await next.click();
    await expect(
      dialog.getByRole('img', { name: title, exact: true }),
    ).toBeVisible();
  }
  await expect(next).toBeDisabled();
  await print.click();
  await expect
    .poll(() => page.evaluate(() => window.printTestCalls.length))
    .toBe(1);
  const [call] = await page.evaluate(() => window.printTestCalls);
  expect(call.sheets).toHaveLength(3);
  expect(call.sheets.every(({ decoded }) => decoded)).toBe(true);
  const [first, blank, last] = call.sheets.map(({ uri }) => svgSource(uri));
  expect(first).toContain('Left boundary');
  expect(blank).not.toMatch(/Left boundary|Second drawing|Last drawing/);
  expect(last).toContain(lastDrawing);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(dialog).toBeVisible();
  expect(await downloadPdf(page, dialog)).toHaveLength(3);
});

test('saves a personal layout preset and restores it without changing the page scope', async ({
  page,
}) => {
  await openFixture(page);
  await openPrintDialog(page);
  const dialog = page.getByRole('dialog', {
    name: en['pdfExport.printTitle'],
    exact: true,
  });
  const combo = (name: string) =>
    dialog.getByRole('combobox', { name: en[name], exact: true });
  const check = (name: string) =>
    dialog.getByRole('checkbox', { name: en[name], exact: true });
  const preset = combo('pdfExport.layoutPreset');
  const scope = combo('pdfExport.scope');
  const paper = combo('pdfExport.paper');
  const orientation = combo('pdfExport.orientation');
  const scale = combo('pdfExport.scale');
  const margin = dialog.getByRole('spinbutton', {
    name: en['pdfExport.margin'],
    exact: true,
  });
  const grid = check('pdfExport.coordinates');
  const preview = check('pdfExport.preview');
  await scope.selectOption('document');
  await preset.selectOption('largeDiagram');
  await expect(paper).toHaveValue('a3');
  await expect(orientation).toHaveValue('landscape');
  await expect(scope).toHaveValue('document');
  await expect(preview).toBeChecked();

  await margin.fill('17');
  await scale.selectOption('actual');
  await grid.check();
  await preview.uncheck();
  await dialog
    .getByRole('button', { name: en['pdfExport.preset.save'], exact: true })
    .click();
  await expect(dialog.getByText(en['pdfExport.preset.saved'])).toBeVisible();

  await page.reload();
  await page
    .getByRole('button', { name: en['project.open'], exact: true })
    .click();
  await expect(page.locator('.save-status')).toHaveText(en['project.saved']);
  await openPrintDialog(page);
  await expect(preset).toHaveValue('standard');
  await expect(scope).toHaveValue('page');
  await expect(preview).toBeChecked();
  await preset.selectOption('personal');
  await expect(paper).toHaveValue('a3');
  await expect(orientation).toHaveValue('landscape');
  await expect(margin).toHaveValue('17');
  await expect(scale).toHaveValue('actual');
  await expect(grid).toBeChecked();
  await expect(scope).toHaveValue('page');
  await expect(preview).toBeChecked();
});

test('the print shortcut previews each sheet and sends the chosen paper to the browser', async ({
  page,
  browserName,
}, testInfo) => {
  await mockPrint(page);
  await openFixture(page);
  await page.locator('.interactive-canvas').focus();
  await page.keyboard.press('ControlOrMeta+p');
  const dialog = page.getByRole('dialog', {
    name: en['pdfExport.printTitle'],
    exact: true,
  });
  const print = dialog.getByRole('button', {
    name: en['pdfExport.printConfirm'],
    exact: true,
  });
  await expect(
    dialog.getByRole('checkbox', {
      name: en['pdfExport.preview'],
      exact: true,
    }),
  ).toBeChecked();
  expect(
    await dialog.evaluate((element) => {
      const event = new KeyboardEvent('keydown', {
        key: 'p',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  await dialog
    .getByRole('combobox', { name: en['pdfExport.scope'], exact: true })
    .selectOption('document');
  await dialog
    .getByRole('combobox', { name: en['pdfExport.paper'], exact: true })
    .selectOption('a6');
  await expect(
    dialog.getByRole('img', { name: firstPageTitle, exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: en['pdfExport.nextPage'], exact: true })
    .click();
  await expect(
    dialog.getByRole('img', { name: secondPageTitle, exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: en['pdfExport.previousPage'], exact: true })
    .click();
  await expect(
    dialog.getByRole('img', { name: firstPageTitle, exact: true }),
  ).toBeVisible();
  await print.click();
  await expect
    .poll(() => page.evaluate(() => window.printTestCalls.length))
    .toBe(1);
  const [call] = await page.evaluate(() => window.printTestCalls);
  expect(call.native).toBe(false);
  expect(call.sheets).toHaveLength(2);
  expect(call.sheets.every(({ decoded }) => decoded)).toBe(true);
  expect(svgSource(call.sheets[0].uri)).toContain('Left boundary');
  expect(svgSource(call.sheets[1].uri)).toContain('Second drawing');
  await expect(dialog).toBeVisible();
  const printHost = page.locator('body > .studio-print-document');
  await expect(printHost).toBeHidden();

  if (browserName === 'chromium' && !testInfo.project.use.isMobile) {
    const pages = pdfPages(await page.pdf({ preferCSSPageSize: true }));
    expect(pages).toHaveLength(2);
    for (const [x, y, width, height] of pages) {
      expect([x, y]).toEqual([0, 0]);
      expect(Math.abs(width - 105 * pointsPerMillimeter)).toBeLessThan(1.5);
      expect(Math.abs(height - 148 * pointsPerMillimeter)).toBeLessThan(1.5);
    }
  }

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(printHost).toHaveCount(0);
  await expect(print).toBeFocused();
});

test('desktop opens the system print command with ready sheets', async ({
  page,
}) => {
  await mockPrint(page, true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.locator('.interactive-canvas').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    1,
  );
  await expect(page.locator('.save-status')).toHaveText(en['project.saved']);

  await activateOfficeMenu(page, 'File', en['pdfExport.printMenu']);
  const dialog = page.getByRole('dialog', {
    name: en['pdfExport.printTitle'],
    exact: true,
  });
  await dialog
    .getByRole('button', { name: en['pdfExport.printConfirm'], exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.printTestCalls.length))
    .toBe(1);
  const [call] = await page.evaluate(() => window.printTestCalls);
  expect(call.native).toBe(true);
  expect(call.sheets).toHaveLength(1);
  expect(call.sheets[0].decoded).toBe(true);
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('button', { name: en['project.cancel'], exact: true })
    .click();
  await expect(page.locator('body > .studio-print-document')).toHaveCount(0);
});
