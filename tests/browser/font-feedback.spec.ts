import { expect, test, type Locator, type Page } from './download-test';
import { readFileSync } from 'node:fs';
import { activateOfficeMenu } from './office-menu-path';
import { hideProperties, waitForCanvasLayout } from './canvas-layout';
import {
  createProject,
  exportProject,
  importProject,
} from '../../packages/project/src/index';
import {
  applyEdit,
  readRichText,
  FONT_FAMILIES,
  fromPlainText,
  TEXT_REGIONS_KEY,
  type RichText,
  type TableTextRegions,
} from '../../packages/editor-core/src/index';

const now = '2026-11-17T10:00:00.000Z';
const fonts = Object.keys(FONT_FAMILIES) as (keyof typeof FONT_FAMILIES)[];
async function textCenter(target: Locator) {
  await waitForCanvasLayout(target);
  return target.evaluate((el) => {
    const region = el.querySelector('[data-text-region]') ?? el;
    const svg = region as SVGGraphicsElement;
    const box =
      svg instanceof SVGForeignObjectElement
        ? {
            x: svg.x.baseVal.value,
            y: svg.y.baseVal.value,
            width: svg.width.baseVal.value,
            height: svg.height.baseVal.value,
          }
        : svg.getBBox();
    const p = new DOMPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    ).matrixTransform(svg.getScreenCTM()!);
    return { x: p.x, y: p.y };
  });
}
async function start(
  page: Page,
  locale: string,
  kind: 'table' | 'rectangle' = 'table',
  scale = 100,
  palette = 'classic',
) {
  await page.addInitScript(
    ({ locale, scale, palette }) =>
      localStorage.setItem(
        'koxora.preferences.v1',
        JSON.stringify({ locale, palette, guiScale: scale, theme: 'dark' }),
      ),
    { locale, scale, palette },
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  const t: Record<string, string> = JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
  let project = createProject('Font feedback', () => crypto.randomUUID(), now);
  const document = project.documents[0],
    sheet = document.pages[0],
    id = crypto.randomUUID();
  project = applyEdit(
    project,
    document.id,
    sheet.id,
    {
      type: 'insert',
      id,
      kind,
      layerId: sheet.layers[0].id,
      position: { x: 0, y: 0 },
      text: 'Alpha Beta',
    },
    now,
  );
  if (kind === 'table')
    project = applyEdit(
      project,
      document.id,
      sheet.id,
      {
        type: 'regionText',
        id,
        target: { type: 'table-cell', row: 1, column: 0 },
        value: fromPlainText('Alpha Beta'),
      },
      now,
    );
  await page.goto('/');
  await page
    .getByRole('button', { name: t['project.import'], exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel(t['project.import'], { exact: true })
    .setInputFiles({
      name: 'fonts.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText(t['project.saved']);
  if (kind !== 'table') await hideProperties(page);
  const rendered = page.locator(`[data-node-id="${id}"]`);
  const target =
    kind === 'table'
      ? rendered.locator('[data-table-cell="1-0"]')
      : rendered.locator('.scene-node');
  const point = await textCenter(target);
  if (kind === 'table') await page.mouse.click(point.x, point.y);
  else await page.mouse.dblclick(point.x, point.y);
  if (kind === 'table') {
    await expect(page.locator('.canvas-table-toolbar')).toBeVisible();
    // Opening the toolbar changes the canvas height during the first pointer
    // gesture. Select the intended cell after that layout, then enter editing.
    const editor = page.locator('.canvas-cell-input [contenteditable]');
    if (await editor.count()) await editor.press('Escape');
    const cell = page.locator('.canvas-table-grid [data-canvas-cell="1-0"]');
    await cell.click();
    await cell.press('F2');
    await expect(
      page.locator('.canvas-cell-input [contenteditable]'),
    ).toHaveText('Alpha Beta');
  } else await expect(page.locator('.canvas-text-dialog')).toBeVisible();
  return { t, rendered };
}
async function selectBeta(editor: Locator) {
  await editor.focus();
  await editor.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const point = (offset: number): [Text, number] => {
      for (const node of nodes) {
        if (offset <= node.length) return [node, offset];
        offset -= node.length;
      }
      throw new Error('The requested word must exist in the editor');
    };
    const range = document.createRange();
    range.setStart(...point(6));
    range.setEnd(...point(10));
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
}
async function choose(
  picker: Locator,
  t: Record<string, string>,
  font: keyof typeof FONT_FAMILIES,
  keyboard = false,
) {
  if (keyboard) await picker.locator('summary').press('Enter');
  else await picker.locator('summary').click();
  const menu = picker.locator('.font-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('button[aria-pressed]')).toHaveCount(fonts.length);
  if (font === 'sans')
    await picker
      .page()
      .screenshot({ path: test.info().outputPath('font-menu.png') });
  expect(await menu.evaluate((el) => el.matches(':popover-open'))).toBe(true);
  const option = menu.getByRole('button', {
    name: t[`text.family.${font}`],
    exact: true,
  });
  if (keyboard) {
    const search = menu.getByRole('searchbox');
    await search.fill(t[`text.family.${font}`]);
    await search.press('ArrowDown');
    await expect(option).toBeFocused();
    await option.press('Enter');
  } else await option.click();
  await expect(menu).toBeHidden();
}
async function exported(page: Page, t: Record<string, string>) {
  await expect(page.locator('.save-status')).toHaveText(t['project.saved']);
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: t['export.download'], exact: true })
    .click();
  return importProject(
    new Uint8Array(readFileSync((await (await pending).path())!)),
  );
}
for (const locale of ['en', 'de']) {
  test(`all font choices escape the table toolbar and retain mixed text ${locale}`, async ({
    page,
  }) => {
    // Exercise every family through the real popover, including all 17 new faces.
    test.slow();
    const { t, rendered } = await start(page, locale);
    const editor = page.locator('.canvas-cell-input [contenteditable]');
    await expect(editor).toHaveText('Alpha Beta');
    await selectBeta(editor);
    await editor.press('ControlOrMeta+i');
    const picker = page.locator('.canvas-table-rich-toolbar .font-picker');
    await expect(picker.locator('summary')).toHaveCSS(
      'list-style-type',
      'none',
    );
    for (const font of fonts) await choose(picker, t, font);
    await expect(editor).toHaveText('Alpha Beta');
    await expect(
      rendered
        .locator('[data-text-region="cell-1-0"] span')
        .filter({ hasText: 'Beta' }),
    ).toHaveCSS('font-style', 'italic');
    await page
      .locator('.canvas-table-toolbar')
      .getByRole('button', { name: t['directTable.finish'], exact: true })
      .click();
    const project = await exported(page, t);
    const regions = project.documents[0].pages[0].nodes[0].extensions[
      TEXT_REGIONS_KEY
    ] as unknown as TableTextRegions;
    expect(regions.cells[1][0]).toBe('Alpha Beta');
    const rich = regions.cellRichText![1][0] as RichText;
    expect(
      rich.paragraphs[0].runs.find((r) => r.text === 'Beta'),
    ).toMatchObject({
      style: { fontFamily: fonts.at(-1), fontStyle: 'italic' },
    });
    expect(
      rich.paragraphs[0].runs.find((r) => r.text === 'Alpha '),
    ).toMatchObject({ style: { fontFamily: 'sans', fontStyle: 'normal' } });
  });
  test(`selected table ranges expose every font and preserve values at 200 percent ${locale}`, async ({
    page,
  }) => {
    const { t, rendered } = await start(page, locale, 'table', 200);
    await page.locator('.canvas-cell-input [contenteditable]').press('Escape');
    const grid = page.locator('.canvas-table-grid');
    await grid.locator('[data-canvas-cell="1-0"]').click();
    await grid
      .locator('[data-canvas-cell="1-1"]')
      .click({ modifiers: ['Shift'] });
    await expect(grid.locator('[aria-selected="true"]')).toHaveCount(2);
    const picker = page.locator('.canvas-table-toolbar .font-picker');
    await choose(picker, t, 'georgia', true);
    await expect(picker.locator('summary')).toBeFocused();
    await expect(grid.locator('[aria-selected="true"]')).toHaveCount(2);
    await expect(
      rendered.locator('[data-text-region="cell-1-0"] span'),
    ).toHaveCSS('font-family', /Georgia/);
    await page
      .locator('.canvas-table-toolbar')
      .getByRole('button', { name: t['directTable.finish'], exact: true })
      .click();
    const project = await exported(page, t);
    const regions = project.documents[0].pages[0].nodes[0].extensions[
      TEXT_REGIONS_KEY
    ] as unknown as TableTextRegions;
    expect(regions.cells[1].slice(0, 2)).toEqual(['Alpha Beta', '']);
    expect(
      regions.cellRichText![1][0]!.paragraphs[0].runs[0].style?.fontFamily,
    ).toBe('georgia');
    expect(
      regions.cellRichText![1][1]!.paragraphs[0].runs[0].style?.fontFamily,
    ).toBe('georgia');
    // Reopening an empty formatted cell uses its saved font for new text.
    // An empty SVG text group has no painted hit target; click the actual
    // middle cell on the table body as a user would.
    // Locator clicks wait for the export notice's layout change to settle.
    await waitForCanvasLayout(rendered.locator('.scene-node'));
    await rendered.locator('.scene-node').click();
    await expect(page.locator('.canvas-table-address')).toHaveText('B2');
    const editor = page.locator('.canvas-cell-input [contenteditable]');
    await expect(
      page.locator('.canvas-table-rich-toolbar .font-picker summary'),
    ).toHaveText(t['text.family.georgia']);
    const richPicker = page.locator('.canvas-table-rich-toolbar .font-picker');
    await choose(richPicker, t, 'consolas');
    await page
      .locator('.canvas-table-toolbar')
      .getByRole('button', { name: t['directTable.finish'], exact: true })
      .click();
    const blank = await exported(page, t);
    const blankRegions = blank.documents[0].pages[0].nodes[0].extensions[
      TEXT_REGIONS_KEY
    ] as unknown as TableTextRegions;
    expect(blankRegions.cells[1][1]).toBe('');
    expect(
      blankRegions.cellRichText![1][1]!.paragraphs[0].runs[0].style?.fontFamily,
    ).toBe('consolas');
    await waitForCanvasLayout(rendered.locator('.scene-node'));
    await rendered.locator('.scene-node').click();
    await expect(page.locator('.canvas-table-address')).toHaveText('B2');
    await expect(richPicker.locator('summary')).toHaveText(
      t['text.family.consolas'],
    );
    const historyUndo = page
      .locator('.canvas-table-toolbar > [role="toolbar"]')
      .getByRole('button', { name: t['rich.undo'], exact: true });
    await historyUndo.click();
    await expect(
      page.locator('.canvas-table-rich-toolbar .font-picker summary'),
    ).toHaveText(t['text.family.georgia']);
    await historyUndo.press('ControlOrMeta+Shift+z');
    await expect(
      page.locator('.canvas-table-rich-toolbar .font-picker summary'),
    ).toHaveText(t['text.family.consolas']);
    await editor.pressSequentially('New cell');
    await expect(editor).toHaveText('New cell');
    await page
      .locator('.canvas-table-toolbar')
      .getByRole('button', { name: t['directTable.finish'], exact: true })
      .click();
    const typed = await exported(page, t);
    const typedRegions = typed.documents[0].pages[0].nodes[0].extensions[
      TEXT_REGIONS_KEY
    ] as unknown as TableTextRegions;
    expect(typedRegions.cells[1][1]).toBe('New cell');
    expect(
      typedRegions.cellRichText![1][1]!.paragraphs[0].runs[0].style?.fontFamily,
    ).toBe('consolas');
  });
}

test('ordinary text windows omit drag instructions and the font popup remains within the editor session', async ({
  page,
}) => {
  const { t } = await start(page, 'en', 'rectangle');
  const dialog = page.locator('.canvas-text-dialog');
  await expect(dialog.locator('.floating-window-help')).toHaveCount(0);
  await expect(dialog).not.toContainText('Drag the window background');
  const picker = dialog.locator('.font-picker');
  await picker.locator('summary').click();
  const search = picker.getByRole('searchbox', {
    name: t['rich.searchFonts'],
    exact: true,
  });
  await search.press('ArrowUp');
  await expect(
    picker.locator('.font-menu button[aria-pressed]').last(),
  ).toBeFocused();
  await search.fill('Georgia');
  await expect(picker.locator('.font-menu button[aria-pressed]')).toHaveCount(
    1,
  );
  await search.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(picker.locator('.font-menu')).toBeHidden();
  await choose(picker, t, 'georgia');
  await expect(dialog).toBeVisible();
});

test('dark High contrast keeps the selected font readable on hover', async ({
  page,
}) => {
  const { t } = await start(page, 'en', 'rectangle', 100, 'contrast');
  const picker = page.locator('.canvas-text-dialog .font-picker');
  await choose(picker, t, 'georgia');
  await picker.locator('summary').click();
  const selected = picker.locator('.font-menu button[aria-pressed=true]');
  await expect(selected).toHaveText(t['text.family.georgia']);
  await selected.hover();
  await expect(selected).toHaveCSS('color', 'rgb(255, 237, 98)');
  await expect(selected).toHaveCSS('background-color', 'rgb(52, 49, 18)');
});

test('bundled fonts load Latin and accented glyph subsets from the Studio origin', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (req) => {
    if (req.resourceType() === 'font') requests.push(req.url());
  });
  await page.goto('/');
  const loaded = await page.evaluate(async () => {
    const faces = await document.fonts.load(
      '16px "Space Grotesk"',
      'Launch · Łódź · İstanbul',
    );
    return faces.map((face) => face.status);
  });
  expect(loaded).toEqual(['loaded', 'loaded']);
  expect(requests.length).toBeGreaterThan(0);
  expect(
    requests.every((url) => new URL(url).origin === new URL(page.url()).origin),
  ).toBe(true);
});

test('local font import validates files, survives restart and falls back without changing a project', async ({
  page,
}) => {
  const { t } = await start(page, 'en', 'rectangle');
  const dialog = page.locator('.canvas-text-dialog');
  const editor = dialog.locator('[contenteditable]');
  await editor.press('ControlOrMeta+a');
  const picker = dialog.locator('.font-picker');
  await picker.locator('summary').click();
  const menu = picker.locator('.font-menu');
  const input = menu.locator('input[type=file]');
  await input.setInputFiles({
    name: 'invalid.woff2',
    mimeType: 'font/woff2',
    buffer: Buffer.from('not a font'),
  });
  await expect(menu.getByRole('alert')).toHaveText(t['fonts.invalid']);
  const buffer = readFileSync(
    'apps/studio-web/public/fonts/caveat-latin-400-normal.woff2',
  );
  await input.setInputFiles({
    name: 'Local Sample.woff2',
    mimeType: 'font/woff2',
    buffer,
  });
  const option = menu.getByRole('button', {
    name: 'Local Sample (local)',
    exact: true,
  });
  await expect(option).toBeVisible();
  await option.click();
  await expect(editor.locator('span').last()).toHaveCSS(
    'font-family',
    /koxora-font-/,
  );
  await editor.press('ControlOrMeta+Enter');
  const project = await exported(page, t);
  const family = readRichText(project.documents[0].pages[0].nodes[0])!
    .paragraphs[0].runs[0].style.fontFamily!;
  expect(family).toMatch(/^koxora-font-[a-f0-9]{64}$/);
  expect(project.assets).toEqual([]);
  expect(JSON.stringify(project)).not.toContain('Local Sample');
  await page.reload();
  const installed = () =>
    page.evaluate(
      (id) =>
        [...document.fonts].some(
          (face) => face.family === id && face.status === 'loaded',
        ),
      family,
    );
  await expect.poll(installed).toBe(true);
  await page
    .getByRole('button', { name: t['project.open'], exact: true })
    .click();
  await expect(page.locator('.save-status')).toHaveText(t['project.saved']);
  await hideProperties(page);
  const node = page.locator(
    `[data-node-id="${project.documents[0].pages[0].nodes[0].id}"] .scene-node`,
  );
  const point = await textCenter(node);
  await page.mouse.dblclick(point.x, point.y);
  await expect(dialog).toBeVisible();
  await expect(picker.locator('summary')).toHaveText('Local Sample (local)');
  await picker.locator('summary').click();
  await menu.getByRole('button', { name: /Remove Local Sample/ }).click();
  await menu
    .getByRole('button', { name: t['fonts.confirm'], exact: true })
    .click();
  await expect(menu.getByRole('status')).toHaveText(t['fonts.removed']);
  await expect.poll(installed).toBe(false);
  await expect(picker.locator('summary')).toContainText('Missing font');
  await menu.getByRole('searchbox').press('Escape');
  await editor.press('ControlOrMeta+Enter');
  expect((await exported(page, t)).documents).toEqual(project.documents);
});

test('local font storage counts unique files and rejects an invalid face or a ninth file', async ({
  page,
}) => {
  const { t } = await start(page, 'en', 'rectangle');
  const picker = page.locator('.canvas-text-dialog .font-picker');
  await picker.locator('summary').click();
  const menu = picker.locator('.font-menu');
  const input = menu.locator('input[type=file]');
  const names = [
    'caveat',
    'pacifico',
    'righteous',
    'raleway',
    'kalam',
    'outfit',
    'nunito',
    'bungee',
    'fraunces',
  ];
  const sample = (name: string) =>
    readFileSync(`apps/studio-web/public/fonts/${name}-latin-400-normal.woff2`);
  const broken = sample('caveat');
  broken.fill(0, Math.floor(broken.length / 2));
  await input.setInputFiles({
    name: 'broken.woff2',
    mimeType: 'font/woff2',
    buffer: broken,
  });
  await expect(menu.getByRole('alert')).toHaveText(t['fonts.invalid']);
  const add = async (name: string, index: number) => {
    await input.setInputFiles({
      name: `Sample ${index}.woff2`,
      mimeType: 'font/woff2',
      buffer: sample(name),
    });
    await expect(input).toBeEnabled();
  };
  for (const [index, name] of names.slice(0, 8).entries()) {
    await add(name, index);
    await expect(menu.getByRole('status')).toContainText(`Sample ${index}`);
  }
  await add(names[0], 9);
  await expect(menu.getByRole('status')).toContainText('Sample 9');
  await add(names[8], 10);
  await expect(menu.getByRole('alert')).toHaveText(t['fonts.limit']);
  await expect(menu.locator('.font-remove')).toHaveCount(8);
});

test('raster exports keep bundled and imported glyphs without sharing private font files', async ({
  page,
  context,
}) => {
  const { t } = await start(page, 'en', 'rectangle');
  const dialog = page.locator('.canvas-text-dialog');
  const editor = dialog.locator('[contenteditable]');
  await editor.fill('Latin Łódź');
  await editor.press('ControlOrMeta+a');
  const picker = dialog.locator('.font-picker');
  await picker.locator('summary').click();
  const menu = picker.locator('.font-menu');
  const bytes = readFileSync(
    'apps/studio-web/public/fonts/bungee-latin-400-normal.woff2',
  );
  await menu.locator('input[type=file]').setInputFiles({
    name: 'Private Face.woff2',
    mimeType: 'font/woff2',
    buffer: bytes,
  });
  await menu
    .getByRole('button', { name: 'Private Face (local)', exact: true })
    .click();
  await selectBeta(editor);
  await picker.locator('summary').click();
  await menu.getByRole('button', { name: 'Caveat', exact: true }).click();
  await editor.press('ControlOrMeta+Enter');
  await expect(page.locator('.save-status')).toHaveText(t['project.saved']);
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
  // Observe actual canvas painting without collecting the face's local ID or name.
  const draws: string[] = [];
  await page.exposeFunction('recordPaintedText', (value: string) =>
    draws.push(value),
  );
  await page.evaluate(() => {
    const paint = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, width) {
      if (this.font.includes('Caveat') || this.font.includes('koxora-font-')) {
        const run = (
          window as unknown as { recordPaintedText: (text: string) => void }
        ).recordPaintedText;
        const family = this.font.includes('Caveat') ? 'bundled' : 'imported';
        if (document.fonts.check(this.font, text))
          run(`${family} ${text.trim()}`);
      }
      if (width === undefined) paint.call(this, text, x, y);
      else paint.call(this, text, x, y, width);
    };
  });
  for (const format of ['svg', 'png', 'jpeg', 'pdf', 'html']) {
    draws.length = 0;
    const pdf = format === 'pdf',
      html = format === 'html';
    if (pdf) await activateOfficeMenu(page, 'File', t['pdfExport.printMenu']);
    else
      await activateOfficeMenu(
        page,
        'File',
        t['office.menu.export'],
        html ? t['office.menu.html'] : t['office.menu.pageImage'],
      );
    const settings = page.getByRole('dialog');
    if (!pdf && !html)
      await settings
        .getByRole('combobox', { name: t['diagramExport.format'] })
        .selectOption(format);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      settings
        .getByRole('button', {
          name: pdf
            ? t['pdfExport.confirm']
            : html
              ? t['htmlExport.confirm']
              : t['diagramExport.confirm'],
          exact: true,
        })
        .click(),
    ]);
    const result = readFileSync((await download.path())!);
    expect(result.includes(bytes)).toBe(false);
    expect(result.toString('latin1')).not.toMatch(
      /data:font|@font-face|Private Face|koxora-font-|\/FontFile/,
    );
    if (format === 'svg' || html) {
      expect(result.toString('utf8')).toContain('Łódź');
      expect(draws).toEqual([]);
    } else {
      await expect
        .poll(() => draws)
        .toEqual(expect.arrayContaining(['imported Latin', 'bundled Łódź']));
      if (pdf) expect(result.toString('latin1')).toContain('/Subtype /Image');
      else {
        // Check the final pixels too. In the center of this light rectangle,
        // the text is the only dark paint on either side of the midpoint.
        const ink = await page.evaluate(
          async (src) => {
            const image = new Image();
            image.src = src;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(image, 0, 0);
            const result = [0, 0];
            for (let side = 0; side < 2; side++) {
              const pixels = ctx.getImageData(
                image.width / 2 + (side - 1) * 60,
                image.height / 2 - 16,
                60,
                32,
              ).data;
              for (let i = 0; i < pixels.length; i += 4)
                if (
                  pixels[i + 3] > 128 &&
                  pixels[i] + pixels[i + 1] + pixels[i + 2] < 400
                )
                  result[side]++;
            }
            return result;
          },
          `data:image/${format};base64,${result.toString('base64')}`,
        );
        expect(Math.min(...ink)).toBeGreaterThan(15);
      }
    }
  }
});
