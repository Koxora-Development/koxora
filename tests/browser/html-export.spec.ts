import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { basename } from 'node:path';
import {
  applyEdit,
  applyWorkbook,
  selectPage,
  type LinkTarget,
} from '../../packages/editor-core/src/index';
import { createProject, exportProject } from '../../packages/project/src/index';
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
  const links: ReadonlyArray<[string, LinkTarget]> = [
    [vectorLabel, { type: 'url', url: referenceUrl }],
    ['Open detail page', { type: 'page', pageId: detail.id }],
    ['Open detail element', { type: 'element', pageId: detail.id, elementId }],
    ['Open blank sheet', { type: 'page', pageId: blank.id }],
    ['Open other project', { type: 'project', projectId: id() }],
  ];
  for (const [index, [label, target]] of links.entries()) {
    const nodeId = id();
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
        geometry: { ...position, width: 360, height: 65, rotation: 0 },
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
  return {
    project: selectPage(project, documentId, overview.id),
    firstSection: `page-${overview.id}`,
    blankSection: `page-${blank.id}`,
    detailSection: `page-${detail.id}`,
    elementAnchor: `element-${elementId}`,
  };
}

async function openHtmlDialog(page: Page) {
  await activateOfficeMenu(page, 'File', 'Export HTML…');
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

test('exports a self-contained offline HTML viewer with working page and element links', async ({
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

  const viewer = await context.newPage();
  const viewerUrls = new Set<string>();
  const networkRequests: string[] = [];
  viewer.on('request', (request) => {
    if (/^https?:/i.test(request.url()) && !viewerUrls.has(request.url()))
      networkRequests.push(request.url());
  });
  async function openDownloadedFile(path: string) {
    // Load the exact file bytes offline on a distinct origin with no app service worker.
    const url = `http://127.0.0.1:4174/${basename(path)}`;
    viewerUrls.add(url);
    await viewer.route(url, (route) =>
      route.fulfill({ path, contentType: 'text/html; charset=utf-8' }),
    );
    await viewer.goto(url);
  }
  await openDownloadedFile(singleFile);
  await expect(viewer.locator('section')).toHaveCount(1);
  const overview = viewer.locator(`#${firstSection}`);
  await expect(overview.locator('.diagram-links a')).toHaveCount(1);
  await expect(overview.locator(`a[href="${referenceUrl}"]`)).toHaveAttribute(
    'target',
    '_blank',
  );

  await openDownloadedFile(documentFile);
  await expect(viewer.locator('section')).toHaveCount(2);
  await expect(overview.locator(`a[href="#${blankSection}"]`)).toHaveCount(1);
  await expect(overview.locator(`a[href="#${detailSection}"]`)).toHaveCount(0);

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
  await expect(blank.getByRole('img')).toHaveCount(0);
  await expect(
    viewer
      .locator(`#${detailSection}`)
      .getByRole('heading', { name: detailTitle }),
  ).toBeVisible();
  await expect(viewer.locator('script')).toHaveCount(0);
  await expect(
    viewer.locator('meta[http-equiv="Content-Security-Policy"]'),
  ).toHaveAttribute('content', /script-src 'none'/);
  const image = overview.getByRole('img', { name: overviewTitle });
  await expect
    .poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  const imageUrl = (await image.getAttribute('src'))!;
  expect(imageUrl).toMatch(/^data:image\/svg\+xml(?:;[^;,]+)*;base64,/);
  const svg = Buffer.from(imageUrl.split(',')[1], 'base64').toString('utf8');
  expect(svg).toContain('&lt;plan&gt; &amp; Grüße 世界');
  expect(svg).toContain('fill="#1269d3"');

  const external = overview.locator(`a[href="${referenceUrl}"]`);
  await expect(external).toHaveAttribute('target', '_blank');
  await expect(external).toHaveAttribute('rel', /\bnoopener\b/);
  await expect(external).toHaveAttribute('rel', /\bnoreferrer\b/);
  await expect(overview.locator('.diagram-links a')).toHaveCount(4);
  await overview.locator(`a[href="#${detailSection}"]`).click();
  await expect.poll(() => new URL(viewer.url()).hash).toBe(`#${detailSection}`);
  await contents.getByRole('link', { name: overviewTitle }).click();
  await expect.poll(() => new URL(viewer.url()).hash).toBe(`#${firstSection}`);
  await overview.locator(`a[href="#${elementAnchor}"]`).press('Enter');
  await expect.poll(() => new URL(viewer.url()).hash).toBe(`#${elementAnchor}`);
  await expect(
    viewer.locator(`#${detailSection} #${elementAnchor}`),
  ).toHaveCount(1);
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
  expect(html).toMatch(/<\/html>$/);
  await page.evaluate(() => window.htmlNativeTest.finish(null));
  await expect(submit).toBeFocused();
  await expect(scope).toHaveValue('document');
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
