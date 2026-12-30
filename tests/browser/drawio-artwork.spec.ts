import { readFileSync } from 'node:fs';
import { test, expect } from './download-test';
import {
  chunk,
  confirm,
  download,
  load,
  open,
  packed,
  waitForOffline,
} from './drawio-helpers';
import { activateOfficeMenu } from './office-menu-path';
import { ARTWORK_FEATURE } from '../../packages/project/src/index';
import {
  elementLink,
  readConnection,
  readRichText,
} from '../../packages/editor-core/src/index';

const graphics = readFileSync('docs/examples/embedded-graphics.drawio', 'utf8');

test('embedded graphics keep their labels, ports and page links through offline edits and export', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await waitForOffline(page);
  const dialog = await open(page);
  await context.setOffline(true);
  const model = graphics.match(
    /<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/,
  )![0];
  const tagged = model.replace(/data:image\/png,([^;]+)/, (_, data) => {
    const source = Buffer.from(data, 'base64');
    return (
      'data:image/png;base64,' +
      Buffer.concat([
        source.subarray(0, 33),
        chunk('tEXt', Buffer.from('Comment\0discard artwork metadata')),
        source.subarray(33),
      ]).toString('base64')
    );
  });
  await load(page, graphics.replace(model, packed(tagged)), 'Lab.drawio');
  const count = (hasText: string) =>
    dialog.locator('.drawio-count').filter({ hasText }).locator('b');
  await expect(count('Shapes with embedded graphics')).toHaveText('3');
  await expect(count('Skipped graphics')).toHaveCount(0);
  await expect(dialog.locator('[data-node-id] > image')).toHaveCount(2);
  await expect(dialog.locator('[data-node-id] > svg')).toHaveCount(1);
  await expect(
    dialog.locator('[data-node-id] [data-external-label="below"]'),
  ).toHaveCount(3);
  await dialog.getByRole('combobox').selectOption('1');
  await expect(count('Shapes with embedded graphics')).toHaveText('1');
  await expect(count('Skipped graphics')).toHaveText('1');
  await expect(dialog.locator('.drawio-label-notes')).toContainText(
    'Only embedded PNG images and simple SVG graphics',
  );
  await dialog.getByRole('combobox').selectOption('0');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const project = await download(page);
  const [office, rack] = project.documents[0].pages;
  const [left, device, right] = office.nodes;
  expect(project.manifest.requiredFeatures).toContain(ARTWORK_FEATURE);
  expect(project.assets).toHaveLength(2);
  expect(left.assetIds).toEqual(right.assetIds);
  expect(device.assetIds).toEqual(rack.nodes[0].assetIds);
  expect(readRichText(device)?.paragraphs[0].runs[0]).toEqual({
    text: 'Switch',
    style: { fontWeight: 700 },
  });
  expect(rack.nodes[1]).toMatchObject({
    kind: 'rectangle',
    content: { text: 'Reserved' },
    assetIds: [],
  });
  expect(elementLink(project, device.id)).toMatchObject({
    target: { pageId: rack.id },
  });
  for (const data of Object.values(project.files))
    expect(Buffer.from(data).includes('discard artwork metadata')).toBe(false);
  const canvas = page.locator('.interactive-canvas');
  await page.getByRole('button', { name: 'Fit content', exact: true }).click();
  await canvas.locator('[data-node-id="' + left.id + '"]').click();
  await canvas.press('ArrowDown');
  const moved = (await download(page)).documents[0].pages[0];
  expect(moved.nodes[0].geometry.y).toBeGreaterThan(left.geometry.y);
  expect(moved.connections[0]).toMatchObject({
    sourceId: left.id,
    targetId: device.id,
  });
  expect(readConnection(moved.connections[0])).toMatchObject({
    sourceAnchor: { x: 1, y: 0.5 },
    targetAnchor: { x: 0, y: 0.5 },
    label: 'LAN 1',
  });
  await activateOfficeMenu(page, 'File', 'Export', 'Page image…');
  const image = page.getByRole('dialog', { name: 'Export page image' });
  await image
    .getByLabel('File format')
    .selectOption({ label: 'SVG vector image (.svg)' });
  const svg = page.waitForEvent('download');
  await image.getByRole('button', { name: 'Export image' }).click();
  const exported = readFileSync((await (await svg).path())!, 'utf8');
  expect(exported.match(/href="data:image\/png;base64,/g)).toHaveLength(2);
  expect(exported).toContain('fill="#3ec3ae"');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(canvas.locator('[data-node-id] > image')).toHaveCount(2);
  await canvas.locator('[data-node-id="' + device.id + '"]').click();
  await canvas.press('Alt+Enter');
  await expect(
    canvas.locator('[data-node-id="' + rack.nodes[0].id + '"] > svg'),
  ).toBeVisible();
});

test('appending graphic pages reuses existing files and restores new ones with one redo', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  const append = async (pages: number) => {
    const dialog = await open(page);
    await load(page, graphics);
    await dialog.getByRole('button', { name: /Append all pages to / }).click();
    await expect(tabs).toHaveCount(pages);
    return download(page);
  };
  const first = await append(3);
  expect(first.assets).toHaveLength(2);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(tabs).toHaveCount(1);
  const original = await download(page);
  expect(original.assets).toHaveLength(0);
  expect(original.manifest.requiredFeatures).not.toContain(ARTWORK_FEATURE);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(tabs).toHaveCount(3);
  // Redo restores the tabs before autosave finishes. Playwright can set
  // files even while the next import's file picker is disabled for saving.
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  expect((await download(page)).assets).toEqual(first.assets);
  const second = await append(5);
  expect(second.assets).toEqual(first.assets);
  expect(second.documents[0].pages[3].nodes.map((n) => n.assetIds)).toEqual(
    first.documents[0].pages[1].nodes.map((n) => n.assetIds),
  );
  await undo.click();
  await expect(tabs).toHaveCount(3);
  expect((await download(page)).assets).toEqual(first.assets);
});

test('a failed save leaves the preview intact, including aspect warnings, for a safe retry', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = await open(page);
  await load(
    page,
    graphics
      .replace('width="168"', 'width="120"')
      .replace('shape=image;', 'image;'),
  );
  await expect(dialog.locator('.drawio-label-notes p')).toHaveText(
    'Graphics fill their frames. Check their proportions against the original.',
  );
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (this.name === 'projects' && typeof key === 'string') {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  const append = dialog.getByRole('button', { name: /Append all pages to / });
  await append.click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Local storage or file access failed',
  );
  await expect(dialog.locator('[data-node-id] > image')).toHaveCount(2);
  await expect(page.locator('.workbook-sheet-tabs [role=tab]')).toHaveCount(1);
  await append.click();
  await expect(dialog).toHaveCount(0);
  const saved = await download(page);
  expect(saved.assets).toHaveLength(2);
  expect(saved.documents[0].pages).toHaveLength(3);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.workbook-sheet-tabs [role=tab]')).toHaveCount(1);
  expect((await download(page)).assets).toHaveLength(0);
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();
});

test('external, active, mislabeled and damaged graphics never reach the renderer or the project', async ({
  page,
}) => {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('remote.invalid')) urls.push(request.url());
  });
  await page.goto('/');
  const dialog = await open(page);
  const svg = (content: string) =>
    'data:image/svg+xml;base64,' +
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
        content +
        '</svg>',
    ).toString('base64');
  const sources = [
    'https://remote.invalid/tracker.png',
    svg('<image href="https://remote.invalid/tracker.png"/>'),
    svg('<script>window.infected=true</script>'),
    'data:image/svg+xml,' +
      Buffer.from('<!DOCTYPE svg><svg/>').toString('base64'),
    svg('<circle r="4"/>').replace('svg+xml', 'png'),
    'data:image/png,AAAA',
    'data:image/jpeg;base64,' + Buffer.alloc(65536).toString('base64'),
  ];
  const model = (sources: string[]) =>
    '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
    sources
      .map(
        (source, i) =>
          '<mxCell id="p' +
          i +
          '" vertex="1" parent="1" value="Label ' +
          i +
          '" style="image;image=' +
          source +
          ';"><mxGeometry width="24" height="24" as="geometry"/></mxCell>',
      )
      .join('') +
    '</root></mxGraphModel>';
  await load(
    page,
    model(['data:image/svg+xml,' + Buffer.alloc(131073).toString('base64')]),
  );
  await expect(dialog.getByRole('alert')).toContainText(
    'Use fewer or smaller embedded graphics',
  );
  await expect(confirm(page)).toBeDisabled();
  await load(page, model(sources));
  await expect(
    dialog
      .locator('.drawio-count')
      .filter({ hasText: 'Skipped graphics' })
      .locator('b'),
  ).toHaveText(String(sources.length));
  await expect(dialog.locator('[data-node-id] > :is(image,svg)')).toHaveCount(
    0,
  );
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const project = await download(page);
  expect(project.assets).toHaveLength(0);
  expect(project.manifest.requiredFeatures).not.toContain(ARTWORK_FEATURE);
  expect(
    project.documents[0].pages[0].nodes.map((n) => n.content.text),
  ).toEqual(sources.map((_, i) => 'Label ' + i));
  expect(JSON.stringify(project)).not.toMatch(/remote\.invalid|data:image/);
  expect(urls).toEqual([]);
  expect(await page.evaluate(() => 'infected' in window)).toBe(false);
});
