import { pathToFileURL } from 'node:url';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  applyEdit,
  DEFAULT_CONNECTION,
  applyWorkbook,
  selectPage,
  type LinkTarget,
} from '../../packages/editor-core/src/index';
import {
  createProject,
  exportProject,
  TABLE_CALCULATION_FEATURE,
  TEXT_REGIONS_FEATURE,
  TEXT_REGIONS_KEY,
} from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

const now = '2026-12-12T12:00:00.000Z';
const id = () => crypto.randomUUID();
const projectTitle = 'Offline workbook';
const overviewTitle = 'Overview page';
const blankTitle = 'Blank sheet';
const detailTitle = 'Detail <view>';
const vectorLabel = 'Visible <plan> & Grüße 世界';
const referenceUrl = 'https://example.com/reference';

declare global {
  interface Window {
    htmlNativeTest: {
      calls: Record<string, unknown>[];
      finish: (path: string | null) => void;
    };
  }
}

function fixture() {
  let project = createProject(projectTitle, id, now);
  const documentId = project.documents[0].id;
  const overview = project.documents[0].pages[0];
  project = applyWorkbook(
    project,
    { type: 'renamePage', pageId: overview.id, title: overviewTitle },
    id,
    now,
  );
  project = applyWorkbook(
    project,
    { type: 'newPage', documentId, title: blankTitle },
    id,
    now,
  );
  const blank = project.documents[0].pages[1];
  project = applyWorkbook(
    project,
    { type: 'newDocument', title: 'Reference' },
    id,
    now,
  );
  const reference = project.documents[1];
  const detail = reference.pages[0];
  project = applyWorkbook(
    project,
    { type: 'renamePage', pageId: detail.id, title: detailTitle },
    id,
    now,
  );
  const elementId = id();
  project = applyEdit(
    project,
    reference.id,
    detail.id,
    {
      type: 'insert',
      id: elementId,
      kind: 'rectangle',
      layerId: detail.layers[0].id,
      position: { x: 0, y: 0 },
      text: 'Detailed diagram element',
    },
    now,
  );
  const pageLinkId = id();
  const links: ReadonlyArray<[string, string, LinkTarget]> = [
    [id(), vectorLabel, { type: 'url', url: referenceUrl }],
    [pageLinkId, 'Open detail page', { type: 'page', pageId: detail.id }],
    [
      id(),
      'Open detail element',
      { type: 'element', pageId: detail.id, elementId },
    ],
    [id(), 'Open blank sheet', { type: 'page', pageId: blank.id }],
    [id(), 'Open other project', { type: 'project', projectId: id() }],
  ];
  for (const [index, [nodeId, label, target]] of links.entries()) {
    const position = { x: -180, y: index * 90 };
    project = applyEdit(
      project,
      documentId,
      overview.id,
      {
        type: 'insert',
        id: nodeId,
        kind: 'rectangle',
        layerId: overview.layers[0].id,
        position,
        geometry: { ...position, width: 1_600, height: 65, rotation: 0 },
        text: label,
      },
      now,
    );
    project = applyEdit(
      project,
      documentId,
      overview.id,
      { type: 'link', id: nodeId, link: { target, actionId: id() } },
      now,
    );
    if (index === 0)
      project = applyEdit(
        project,
        documentId,
        overview.id,
        { type: 'format', ids: [nodeId], patch: { fill: '#1269d3' } },
        now,
      );
  }
  for (const [owner, page, node, text] of [
    [documentId, overview.id, pageLinkId, 'Open detail page'],
    [reference.id, detail.id, elementId, 'Detailed diagram element'],
  ])
    project = applyEdit(
      project,
      owner,
      page,
      {
        type: 'richText',
        id: node,
        value: {
          version: 1,
          paragraphs: [
            { align: 'center', runs: [{ text, style: { fontWeight: 700 } }] },
          ],
        },
      },
      now,
    );
  return {
    project: selectPage(project, documentId, overview.id),
    firstSection: `page-${overview.id}`,
    blankSection: `page-${blank.id}`,
    detailSection: `page-${detail.id}`,
    elementAnchor: `element-${elementId}`,
  };
}

async function openHtmlDialog(page: Page) {
  await activateOfficeMenu(page, 'File', 'Export', 'HTML…');
  const dialog = page.getByRole('dialog', { name: 'Export HTML', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function downloadHtml(
  page: Page,
  dialog: Awaited<ReturnType<typeof openHtmlDialog>>,
  testInfo: TestInfo,
  outputName: string,
) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Save as HTML', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.html$/);
  await expect(dialog).toHaveCount(0);
  const file = testInfo.outputPath(outputName);
  await download.saveAs(file);
  return file;
}

test('exports inline SVG with offline links and zoom in a self-contained HTML viewer', async ({
  page,
  context,
}, testInfo) => {
  const { project, firstSection, blankSection, detailSection, elementAnchor } =
    fixture();
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'offline.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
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

  let dialog = await openHtmlDialog(page);
  await expect(dialog.getByRole('combobox', { name: 'Pages' })).toHaveValue(
    'page',
  );
  const singleFile = await downloadHtml(page, dialog, testInfo, 'active.html');
  dialog = await openHtmlDialog(page);
  await dialog
    .getByRole('combobox', { name: 'Pages' })
    .selectOption('document');
  const documentFile = await downloadHtml(
    page,
    dialog,
    testInfo,
    'document.html',
  );
  dialog = await openHtmlDialog(page);
  await dialog.getByRole('combobox', { name: 'Pages' }).selectOption('project');
  const projectFile = await downloadHtml(
    page,
    dialog,
    testInfo,
    'project.html',
  );

  // Firefox rejects offline navigations before Playwright can fulfill them.
  // The viewer is isolated from the app and every navigation is served from disk.
  await context.setOffline(false);
  const viewer = await context.newPage();
  const viewerFiles = new Map<string, string>();
  const networkRequests: string[] = [];
  await viewer.route('**/*', (route) => {
    const url = route.request().url();
    const path = viewerFiles.get(url);
    if (path)
      return route.fulfill({ path, contentType: 'text/html; charset=utf-8' });
    networkRequests.push(url);
    return route.abort();
  });
  async function openDownloadedFile(path: string) {
    const url = `http://127.0.0.1:4174/${basename(path)}`;
    viewerFiles.set(url, path);
    await viewer.goto(url);
  }
  await openDownloadedFile(singleFile);
  await expect(viewer.locator('section')).toHaveCount(1);
  const overview = viewer.locator(`#${firstSection}`);
  const drawing = overview.locator('svg.diagram-canvas');
  await expect(drawing.locator('a')).toHaveCount(1);
  await expect(overview.locator(`a[href="${referenceUrl}"]`)).toHaveAttribute(
    'target',
    '_blank',
  );

  await openDownloadedFile(documentFile);
  await expect(viewer.locator('section')).toHaveCount(2);
  await expect(drawing.locator(`a[href="#${blankSection}"]`)).toHaveCount(1);
  await expect(drawing.locator(`a[href="#${detailSection}"]`)).toHaveCount(0);

  await openDownloadedFile(projectFile);
  await expect(viewer).toHaveTitle(projectTitle);
  expect(
    await viewer
      .locator('section')
      .evaluateAll((pages) => pages.map((section) => section.id)),
  ).toEqual([firstSection, blankSection, detailSection]);
  const contents = viewer.getByRole('navigation', { name: 'Contents' });
  await expect(
    contents.getByRole('link', { name: overviewTitle }),
  ).toHaveAttribute('href', `#${firstSection}`);
  const blank = viewer.locator(`#${blankSection}`);
  await expect(blank.getByRole('heading', { name: blankTitle })).toBeVisible();
  await expect(blank.locator('svg')).toHaveCount(0);
  const detail = viewer.locator(`#${detailSection}`);
  await expect(
    detail.getByRole('heading', { name: detailTitle }),
  ).toBeVisible();
  await expect(viewer.locator('img, image, script, foreignObject')).toHaveCount(
    0,
  );
  expect(readFileSync(projectFile, 'utf8')).not.toMatch(
    /data:image\/|;base64,/i,
  );
  await expect(
    viewer.locator('meta[http-equiv="Content-Security-Policy"]'),
  ).toHaveAttribute('content', /script-src 'none'/);
  const external = drawing.locator(`a[href="${referenceUrl}"]`);
  const renderedLabel = external.locator('g text');
  await expect(renderedLabel).toHaveText(vectorLabel);
  await expect(external.locator('g path[fill="#1269d3"]')).toBeVisible();
  expect(
    await renderedLabel.evaluate((text) => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(text);
      selection?.removeAllRanges();
      selection?.addRange(range);
      const selectedText = selection?.toString();
      selection?.removeAllRanges();
      return selectedText;
    }),
  ).toBe(vectorLabel);
  await expect(external).toHaveAttribute('target', '_blank');
  await expect(external).toHaveAttribute('rel', /\bnoopener\b/);
  await expect(external).toHaveAttribute('rel', /\bnoreferrer\b/);
  await expect(drawing.locator('a')).toHaveCount(4);
  const clips = await viewer.locator('svg.diagram-canvas').evaluateAll((svgs) =>
    svgs.map((svg) => {
      const ids = [...svg.querySelectorAll('clipPath[id]')].map(
        (clip) => clip.id,
      );
      const references = [...svg.querySelectorAll('[clip-path]')].map(
        (node) =>
          /^url\(#(.+)\)$/.exec(node.getAttribute('clip-path') ?? '')?.[1],
      );
      return { ids, local: references.every((id) => id && ids.includes(id)) };
    }),
  );
  expect(clips).toHaveLength(2);
  expect(clips.every(({ ids, local }) => ids.length > 0 && local)).toBe(true);
  const clipIds = clips.flatMap(({ ids }) => ids);
  expect(new Set(clipIds).size).toBe(clipIds.length);

  const zoom = overview.getByRole('group', { name: 'Diagram zoom' });
  await expect(
    zoom.getByRole('radio', { name: 'Fit', exact: true }),
  ).toBeChecked();
  const width = () =>
    drawing.evaluate((svg) => svg.getBoundingClientRect().width);
  const fitWidth = await width();
  await zoom.getByRole('radio', { name: '100%', exact: true }).check();
  await expect.poll(width).toBeGreaterThan(fitWidth);
  const actualWidth = await width();
  await zoom.getByRole('radio', { name: '200%', exact: true }).check();
  await expect
    .poll(async () => (await width()) / actualWidth)
    .toBeCloseTo(2, 1);
  const viewport = overview.locator('.diagram-viewport');
  await viewport.press('ArrowRight');
  await expect
    .poll(() => viewport.evaluate((region) => region.scrollLeft))
    .toBeGreaterThan(0);

  const pageLink = drawing.locator(`a[href="#${detailSection}"]`);
  await expect(pageLink).toHaveAccessibleName(
    `Open detail page → ${detailTitle}`,
  );
  await pageLink.click();
  await expect.poll(() => new URL(viewer.url()).hash).toBe(`#${detailSection}`);
  await expect(
    detail.getByRole('radio', { name: 'Fit', exact: true }),
  ).toBeChecked();
  await contents.getByRole('link', { name: overviewTitle }).click();
  await expect.poll(() => new URL(viewer.url()).hash).toBe(`#${firstSection}`);
  await expect(
    zoom.getByRole('radio', { name: '200%', exact: true }),
  ).toBeChecked();
  await drawing.locator(`a[href="#${elementAnchor}"]`).press('Enter');
  await expect.poll(() => new URL(viewer.url()).hash).toBe(`#${elementAnchor}`);
  await expect(detail.locator(`svg g#${elementAnchor}`)).toHaveCount(1);
  expect(networkRequests).toEqual([]);
});

test('uses desktop Save As for HTML and retains the scope after cancellation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const records = new Map<string, string>();
    window.htmlNativeTest = { calls: [], finish: () => {} };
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
            if (command === 'diagram_export') {
              window.htmlNativeTest.calls.push({ ...args, command });
              return new Promise((resolve) => {
                window.htmlNativeTest.finish = resolve;
              });
            }
            throw 'storage';
          },
        },
      },
    });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.locator('.interactive-canvas').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.interactive-canvas [data-node-id]')).toHaveCount(
    1,
  );
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');

  const dialog = await openHtmlDialog(page);
  const scope = dialog.getByRole('combobox', { name: 'Pages', exact: true });
  const submit = dialog.getByRole('button', {
    name: 'Save as HTML',
    exact: true,
  });
  await scope.selectOption('document');
  const style = dialog.getByRole('combobox', { name: 'HTML page style' });
  await style.selectOption('lagoon');
  const dark = dialog.getByRole('radio', { name: 'Dark' });
  await dark.check();
  await submit.click();
  await expect
    .poll(() => page.evaluate(() => window.htmlNativeTest.calls.length))
    .toBe(1);
  const first = await page.evaluate(() => window.htmlNativeTest.calls[0]);
  expect(first).toMatchObject({
    command: 'diagram_export',
    format: 'html',
    labels: { filter: 'HTML document (.html)', overwrite: 'Replace file' },
  });
  expect(Object.hasOwn(first, 'path')).toBe(false);
  const html = Buffer.from(first.bytes as number[]).toString('utf8');
  expect(html).toMatch(/^<!DOCTYPE html>/);
  expect(html).toContain('#0e2028');
  await expect(style).toBeDisabled();
  await expect(dark).toBeDisabled();
  expect(html).toMatch(/<\/html>$/);
  await page.evaluate(() => window.htmlNativeTest.finish(null));
  await expect(submit).toBeFocused();
  await expect(scope).toHaveValue('document');
  await expect(style).toHaveValue('lagoon');
  await expect(dark).toBeChecked();
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await submit.click();
  await expect
    .poll(() => page.evaluate(() => window.htmlNativeTest.calls.length))
    .toBe(2);
  await page.evaluate(() =>
    window.htmlNativeTest.finish('/chosen/workbook.html'),
  );
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
});

test('the optional connection index filters and follows visible ends offline without script', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(60_000);
  let { project } = fixture();
  const document = project.documents[0],
    sheet = document.pages[0],
    layerId = sheet.layers[0].id;
  const [source, , target] = sheet.nodes;
  const edges = [id(), id(), id(), id()];
  for (const [index, label] of [
    '<script>test</script>',
    '',
    'Hidden relation',
    'Loose end',
  ].entries()) {
    project = applyEdit(
      project,
      document.id,
      sheet.id,
      {
        type: 'connect',
        id: edges[index],
        layerId,
        sourceId: index === 1 ? target.id : source.id,
        ...(index === 3
          ? { targetPoint: { x: 700, y: 800 } }
          : { targetId: index === 1 ? source.id : target.id }),
        options: { ...DEFAULT_CONNECTION, arrow: true, label },
      },
      now,
    );
  }
  const model = project.documents[0].pages[0];
  const hidden = id();
  model.layers.push({ ...model.layers[0], id: hidden, visible: false });
  model.connections[2].layerId = hidden;
  const table = model.nodes[2];
  table.kind = 'table';
  table.content.text = '=12345*0';
  table.extensions[TEXT_REGIONS_KEY] = {
    version: 1,
    type: 'table',
    headerRow: true,
    cells: [['=12345*0']],
    formulas: true,
  };
  project.manifest.requiredFeatures.push(
    TEXT_REGIONS_FEATURE,
    TABLE_CALCULATION_FEATURE,
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'index.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  let dialog = await openHtmlDialog(page);
  const option = { name: /linked list of connections/i };
  await expect(dialog.getByRole('checkbox', option)).not.toBeChecked();
  const plain = await downloadHtml(page, dialog, testInfo, 'plain.html');
  expect(readFileSync(plain, 'utf8')).not.toContain(
    '<details class="connection-index">',
  );
  dialog = await openHtmlDialog(page);
  await dialog.getByRole('checkbox', option).check();
  const path = await downloadHtml(page, dialog, testInfo, 'index.html');
  expect(readFileSync(path, 'utf8')).not.toContain('Hidden relation');
  for (const file of [plain, path])
    expect(readFileSync(file, 'utf8')).not.toContain('12345*0');
  const viewer = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 720 },
  });
  try {
    await viewer.route('**/*', (route) =>
      route.request().url() === 'http://127.0.0.1:4174/index.html'
        ? route.fulfill({ path, contentType: 'text/html; charset=utf-8' })
        : route.abort(),
    );
    await viewer.goto('http://127.0.0.1:4174/index.html');
    await expect(viewer.locator('script')).toHaveCount(0);
    const index = viewer.locator('.connection-index');
    await index.locator('summary').press('Enter');
    const rows = index.locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(index).not.toContainText('Loose end');
    await expect(index).toContainText('<script>test</script>');
    await index.getByRole('checkbox').press('Space');
    await expect(index.locator('tbody tr:visible')).toHaveCount(1);
    const links = index.locator('tbody tr:visible a');
    await expect(links).toHaveCount(3);
    await expect(links.nth(2)).toHaveText('0');
    for (const [i, targetId] of [source.id, edges[0], target.id].entries()) {
      const link = links.nth(i);
      await expect(link).toHaveAttribute('href', '#element-' + targetId);
      await link.press('Enter');
      await expect(viewer.locator('.diagram-target:target')).toHaveAttribute(
        'id',
        'element-' + targetId,
      );
    }
    expect(
      await viewer.evaluate(() => window.document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  } finally {
    await viewer.close();
  }
});

test('HTML styles change only the viewer, including personal and installed palettes', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const customPalette = {
      version: 1,
      name: 'Private palette',
      accent: '#006655',
      surface: '#114477',
      brightness: 55,
      contrast: 55,
    };
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({
        theme: 'dark',
        palette: 'rose',
        customPalette,
        marketplacePalette: {
          ...customPalette,
          name: 'Installed palette',
          accent: '#bd8c29',
        },
      }),
    );
  });
  const { project } = fixture();
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'viewer.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const pref = () =>
    page.evaluate(() => localStorage.getItem('koxora.preferences.v1'));
  const saved = await pref();
  const viewer = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 720 },
  });
  try {
    let drawing = '';
    const colors = new Set<string>();
    for (const choice of ['classic', 'custom', 'marketplace']) {
      const dialog = await openHtmlDialog(page);
      const palette = dialog.getByRole('combobox', { name: 'HTML page style' });
      await expect(palette).toHaveValue('classic');
      await expect(palette.locator('option[value=custom]')).toHaveText(
        'Private palette · Custom',
      );
      await expect(palette.locator('option[value=marketplace]')).toHaveText(
        'Installed palette · Marketplace',
      );
      await expect(dialog.getByRole('radio', { name: 'Light' })).toBeChecked();
      if (choice !== 'classic') {
        await palette.selectOption(choice);
        await dialog.getByRole('radio', { name: 'Light' }).press('ArrowRight');
        await expect(dialog.getByRole('radio', { name: 'Dark' })).toBeChecked();
      }
      const preview = await dialog
        .locator('label:has(input[type=radio]:checked) .html-theme-preview')
        .evaluate((node) => getComputedStyle(node).backgroundColor);
      const path = await downloadHtml(page, dialog, testInfo, choice + '.html');
      const html = readFileSync(path, 'utf8');
      expect(html).not.toMatch(/Private palette|Installed palette|<script>/);
      await viewer.setContent(html);
      await expect(viewer.locator('html')).toHaveCSS(
        'background-color',
        preview,
      );
      colors.add(
        await viewer
          .locator('a')
          .first()
          .evaluate((el) => getComputedStyle(el).color),
      );
      const svg = await viewer
        .locator('svg.diagram-canvas')
        .evaluate((node) => node.outerHTML);
      if (!drawing) drawing = svg;
      else expect(svg).toBe(drawing);
      expect(await pref()).toBe(saved);
    }
    expect(colors.size).toBe(3);
  } finally {
    await viewer.close();
  }
});
test('presentation and layer controls in one local file omit excluded links and invisible objects', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(75000);
  const { project, firstSection, blankSection, detailSection, elementAnchor } =
    fixture();
  const sheet = project.documents[0].pages[0];
  sheet.layers[0].title = 'Campus';
  const other = id(),
    omitted = id(),
    secret = id();
  for (const [key, title, visible] of [
    [other, 'Annex <a> & 🎨', true],
    [omitted, 'Internal only', true],
    [secret, 'Never included', false],
  ] as const)
    sheet.layers.push({ ...sheet.layers[0], id: key, title, visible });
  sheet.nodes[0].layerId = omitted;
  sheet.nodes[1].layerId = other;
  sheet.nodes[3].layerId = secret;
  const next = applyEdit(
    project,
    project.documents[0].id,
    sheet.id,
    {
      type: 'connect',
      id: id(),
      layerId: sheet.layers[0].id,
      sourceId: sheet.nodes[1].id,
      targetId: sheet.nodes[2].id,
      options: { ...DEFAULT_CONNECTION, label: 'Link Annex' },
    },
    now,
  );
  const selected = applyEdit(
    next,
    project.documents[0].id,
    sheet.id,
    { type: 'format', ids: [sheet.nodes[4].id], patch: { opacity: 0 } },
    now,
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Import .koxora', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Import .koxora', { exact: true })
    .setInputFiles({
      name: 'training.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(selected)),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = await openHtmlDialog(page);
  await dialog.getByRole('combobox', { name: 'Pages' }).selectOption('project');
  await dialog.getByRole('checkbox', { name: /linked list/ }).check();
  await dialog.getByRole('checkbox', { name: /switch layers/ }).check();
  await dialog.locator('.html-review summary').press('Enter');
  await expect(dialog.locator('.html-review')).not.toContainText(
    'Never included',
  );
  await dialog.getByRole('checkbox', { name: 'Internal only' }).press('Space');
  await expect(dialog.locator('.html-review')).not.toContainText(referenceUrl);
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('html-preview.png') });
  const file = await downloadHtml(page, dialog, info, 'presentation.html');
  const raw = readFileSync(file, 'utf8');
  for (const hidden of [
    'Never included',
    'Open blank sheet',
    'Open other project',
    referenceUrl,
    'Internal only',
    omitted,
    secret,
    'Visible &lt;plan&gt;',
    '<script',
    '<a> & 🎨',
  ])
    expect(raw.includes(hidden), hidden).toBe(false);
  const viewer = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 1180, height: 850 },
  });
  try {
    const external: string[] = [];
    const fromDisk = !process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    const local = fromDisk
      ? pathToFileURL(file).href
      : 'http://127.0.0.1:4174/presentation.html';
    // Managed Chromium disables file navigation. Fulfil only this document from disk.
    await viewer.route('**/*', (route) => {
      const url = route.request().url();
      if (url === local && fromDisk) return route.continue();
      if (url === local)
        return route.fulfill({
          path: file,
          contentType: 'text/html; charset=utf-8',
        });
      external.push(url);
      return route.abort();
    });
    await viewer.goto(local);
    await expect(viewer.locator('section:visible')).toHaveCount(3);
    const overview = viewer.locator('#' + firstSection),
      annex = overview.getByRole('checkbox', { name: /Annex/ });
    await overview.locator('.connection-index summary').press('Enter');
    const row = overview.locator('tbody tr');
    await expect(row).toHaveCount(1);
    await annex.press('Space');
    await expect(row).toBeHidden();
    await expect(
      overview.locator('svg a[href="#' + detailSection + '"]'),
    ).toBeHidden();
    await expect(
      overview.locator('svg a[href="#' + elementAnchor + '"]'),
    ).toBeVisible();
    const target = viewer.locator('#' + detailSection).getByRole('checkbox');
    await target.press('Space');
    await expect(
      overview.locator('svg a[href="#' + elementAnchor + '"]'),
    ).toBeHidden();
    await viewer.getByRole('button', { name: 'Reset view' }).press('Enter');
    await expect(row).toBeVisible();
    await viewer
      .getByRole('checkbox', { name: 'Presentation mode' })
      .press('Space');
    await expect(viewer.locator('section:visible')).toHaveCount(1);
    if (process.env.KOXORA_CAPTURE)
      await viewer.screenshot({ path: info.outputPath('html-viewer.png') });
    await overview.getByRole('link', { name: 'Next page' }).press('Enter');
    await expect(viewer.locator('#' + blankSection)).toBeVisible();
    await viewer
      .locator('#' + blankSection)
      .getByRole('link', { name: 'Previous page' })
      .press('Enter');
    await overview
      .locator('svg a[href="#' + elementAnchor + '"]')
      .press('Enter');
    await expect(viewer.locator('#' + elementAnchor)).toBeVisible();
    await expect(overview).toBeHidden();
    await viewer.getByRole('link', { name: 'Back to contents' }).press('Enter');
    await expect(viewer.locator('section:visible')).toHaveCount(0);
    await viewer
      .getByRole('navigation')
      .getByRole('link', { name: overviewTitle })
      .press('Enter');
    await expect(overview).toBeVisible();
    await viewer
      .getByRole('checkbox', { name: 'Exit presentation' })
      .press('Space');
    await expect(viewer.locator('section:visible')).toHaveCount(3);
    await viewer.setViewportSize({ width: 390, height: 844 });
    // The vertical scrollbar can take up part of the layout viewport.
    const widths = await viewer.evaluate(() => ({
      viewport: window.innerWidth,
      visible: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(widths.viewport).toBe(390);
    expect(widths.visible).toBeGreaterThan(0);
    expect(widths.content).toBeLessThanOrEqual(widths.visible);
    expect(external).toEqual([]);
  } finally {
    await viewer.close();
  }
});
