import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import {
  applyEdit,
  applyWorkbook,
  selectPage,
} from '../../packages/editor-core/src/index';
import {
  createProject,
  exportProject,
  synchronizeIndexes,
} from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

const now = '2026-12-05T12:00:00.000Z';
const id = () => crypto.randomUUID();
const linkUrl = 'https://example.com/reference';
const firstLabel = 'Vector source';
const chartTitle = 'Quarterly totals';

function fixture() {
  let project = createProject('Print workbook', id, now);
  const documentId = project.documents[0].id;
  for (const title of ['Unicode', 'Blank'])
    project = applyWorkbook(
      project,
      { type: 'newPage', documentId, title },
      id,
      now,
    );
  const [first, second, third] = project.documents[0].pages;
  const externalNode = id();
  const internalNode = id();
  const blankLinkNode = id();
  for (const [page, nodeId, x, label] of [
    [first, externalNode, -300, firstLabel],
    [first, internalNode, 120, 'Go to Unicode page'],
    [first, blankLinkNode, 395, 'Go to blank page'],
    [second, id(), 60, 'Unicode 世界'],
  ] as const) {
    project = applyEdit(
      project,
      documentId,
      page.id,
      {
        type: 'insert',
        id: nodeId,
        kind: 'rectangle',
        layerId: page.layers[0].id,
        position: { x, y: -70 },
        geometry: { x, y: -70, width: 220, height: 100, rotation: 0 },
        text: label,
      },
      now,
    );
  }
  const datasetId = id();
  const categoryFieldId = id();
  const valueFieldId = id();
  project = synchronizeIndexes({
    ...project,
    datasets: [
      {
        id: datasetId,
        schemaVersion: '1.0.0',
        title: 'Quarterly orders',
        fields: [
          {
            id: categoryFieldId,
            name: 'Month',
            type: 'string',
            nullable: false,
            extensions: {},
          },
          {
            id: valueFieldId,
            name: 'Orders',
            type: 'number',
            nullable: false,
            extensions: {},
          },
        ],
        rows: [
          { [categoryFieldId]: 'May', [valueFieldId]: 18 },
          { [categoryFieldId]: 'June', [valueFieldId]: 23 },
        ],
        source: { kind: 'embedded' },
        extensions: {},
      },
    ],
  });
  project = applyEdit(
    project,
    documentId,
    first.id,
    {
      type: 'insertChart',
      id: id(),
      layerId: first.layers[0].id,
      position: { x: 20, y: 240 },
      settings: {
        title: chartTitle,
        type: 'column',
        palette: 'studio',
        datasetId,
        categoryFieldId,
        valueFieldId,
      },
    },
    now,
  );
  project = applyEdit(
    project,
    documentId,
    first.id,
    {
      type: 'link',
      id: externalNode,
      link: { actionId: id(), target: { type: 'url', url: linkUrl } },
    },
    now,
  );
  for (const [nodeId, target] of [
    [internalNode, second],
    [blankLinkNode, third],
  ] as const) {
    project = applyEdit(
      project,
      documentId,
      first.id,
      {
        type: 'link',
        id: nodeId,
        link: { actionId: id(), target: { type: 'page', pageId: target.id } },
      },
      now,
    );
  }
  return selectPage(project, documentId, first.id);
}

function inspectPdf(bytes: Buffer) {
  const source = bytes.toString('latin1');
  expect(source).toMatch(/^%PDF-1\.4\r?\n/);
  expect(source.trimEnd()).toMatch(/%%EOF$/);

  const pages = Array.from(
    source.matchAll(/^\d+ 0 obj\r?\n<<\s*\/Type\s+\/Page\b[\s\S]*?^endobj$/gm),
    ([dictionary]) => {
      const objectNumber = Number(/^\d+/.exec(dictionary)?.[0]);
      const mediaBox = /\/MediaBox\s*\[([^\]]+)\]/.exec(dictionary)?.[1];
      const contentRef = /\/Contents\s+(\d+) 0 R/.exec(dictionary)?.[1];
      if (!mediaBox || !contentRef)
        throw new Error('PDF page lacks paper dimensions or a content stream');
      const stream = new RegExp(
        '^' + contentRef + ' 0 obj\\r?\\n<<([\\s\\S]*?)>>\\r?\\nstream\\r?\\n',
        'm',
      ).exec(source);
      if (!stream) throw new Error('PDF content stream is missing');
      const length = Number(/\/Length\s+(\d+)/.exec(stream[1])?.[1]);
      if (!Number.isSafeInteger(length))
        throw new Error('PDF content stream length is invalid');
      const offset = stream.index + stream[0].length;
      const payload = bytes.subarray(offset, offset + length);
      const commands = stream[1].includes('/FlateDecode')
        ? inflateSync(payload).toString('latin1')
        : payload.toString('latin1');
      return {
        objectNumber,
        dictionary,
        dimensions: mediaBox.trim().split(/\s+/).map(Number),
        commands,
      };
    },
  );
  expect(Number(/\/Count\s+(\d+)/.exec(source)?.[1])).toBe(pages.length);
  return { source, pages };
}

async function openPrintDialog(page: Page) {
  await activateOfficeMenu(page, 'File', 'Print…');
  const dialog = page.getByRole('dialog', { name: 'Print', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function downloadPdf(
  page: Page,
  dialog: Awaited<ReturnType<typeof openPrintDialog>>,
) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Save as PDF', exact: true }).click(),
  ]);
  // WebKit can replace the space in the browser's filename suggestion.
  expect(download.suggestedFilename()).toMatch(
    /^koxora-Print[ _]workbook\.pdf$/,
  );
  await expect(dialog).toHaveCount(0);
  return inspectPdf(readFileSync((await download.path())!));
}

test('exports vector PDF offline and preserves Unicode, blank sheets and links in document output', async ({
  page,
  context,
}) => {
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
      buffer: Buffer.from(await exportProject(fixture())),
    });
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          {
            once: true,
          },
        ),
      );
  });
  await context.setOffline(true);

  let dialog = await openPrintDialog(page);
  await expect(dialog.getByRole('combobox', { name: 'Pages' })).toHaveValue(
    'page',
  );
  const single = await downloadPdf(page, dialog);
  expect(single.pages).toHaveLength(1);
  const [active] = single.pages;
  expect(active.dimensions).toEqual([
    0,
    0,
    expect.closeTo(595.276, 2),
    expect.closeTo(841.89, 2),
  ]);
  expect(active.commands).toContain('(' + firstLabel + ') Tj');
  expect(active.commands).toContain('(' + chartTitle + ') Tj');
  expect(active.commands).toContain('(May) Tj');
  expect(active.commands).toMatch(/(?:^|\n)B(?:\r?\n|$)/);
  expect(active.dictionary).toContain('/URI (' + linkUrl + ')');
  expect(active.dictionary).not.toContain('/Dest ');
  expect(single.source).not.toMatch(/\/Subtype\s*\/Image\b/);

  dialog = await openPrintDialog(page);
  await dialog
    .getByRole('combobox', { name: 'Pages' })
    .selectOption('document');
  await dialog
    .getByRole('combobox', { name: 'Paper size' })
    .selectOption('letter');
  await dialog
    .getByRole('combobox', { name: 'Orientation' })
    .selectOption('landscape');
  const complete = await downloadPdf(page, dialog);
  expect(complete.pages.map(({ dimensions }) => dimensions)).toEqual([
    [0, 0, 792, 612],
    [0, 0, 792, 612],
    [0, 0, 792, 612],
  ]);
  const [vector, unicode, blank] = complete.pages;
  expect(vector.commands).toContain('(' + firstLabel + ') Tj');
  expect(vector.dictionary).toContain('/URI (' + linkUrl + ')');
  expect(vector.dictionary).toContain(
    '/Dest [' + unicode.objectNumber + ' 0 R /Fit]',
  );
  expect(complete.source).toMatch(/\/Subtype\s*\/Image\b/);
  expect(unicode.commands).toMatch(/\/I\d+ Do\b/);
  expect(blank.commands).not.toMatch(/\b(?:BT|Do|B)\b/);

  dialog = await openPrintDialog(page);
  await dialog
    .getByRole('combobox', { name: 'Pages' })
    .selectOption('selection');
  await dialog.getByRole('checkbox', { name: '3. Blank', exact: true }).check();
  const subset = await downloadPdf(page, dialog);
  expect(subset.pages).toHaveLength(2);
  const [selectedVector, selectedBlank] = subset.pages;
  expect(selectedVector.dictionary).toContain('/URI (' + linkUrl + ')');
  expect(selectedVector.dictionary.match(/\/Dest \[\d+ 0 R \/Fit\]/g)).toEqual([
    '/Dest [' + selectedBlank.objectNumber + ' 0 R /Fit]',
  ]);
  expect(selectedBlank.commands).not.toMatch(/\b(?:BT|Do|B)\b/);
  await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
});

test('keeps PDF feedback visible in a narrow window at 200% scale', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 650 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'en', guiScale: 200 }),
    ),
  );
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: 'New blank project', exact: true })
    .click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');

  const dialog = await openPrintDialog(page);
  const submit = dialog.getByRole('button', {
    name: 'Save as PDF',
    exact: true,
  });
  await submit.click();
  const error = dialog.getByRole('alert');
  await expect(error).toHaveText('This page has no visible content to export.');
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeFocused();
});
