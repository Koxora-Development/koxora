import { readFileSync } from 'node:fs';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { test, expect, type Page } from './download-test';
import { activateOfficeMenu } from './office-menu-path';
import { crc32, importProject } from '../../packages/project/src/index';
import {
  buildScene,
  elementLink,
  readConnection,
  readRichText,
  ELEMENT_KEY,
} from '../../packages/editor-core/src/index';
const campus = readFileSync('docs/examples/campus.drawio', 'utf8');
const linked = readFileSync('docs/examples/page-links.drawio', 'utf8');
const formatted = readFileSync('docs/examples/formatted-labels.drawio', 'utf8');
const models = [
  ...campus.matchAll(/<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/g),
].map((m) => m[0]);
const packed = (model: string) =>
  deflateRawSync(encodeURIComponent(model)).toString('base64');
const mixed = campus.replace(models[1], packed(models[1]));
async function open(page: Page) {
  await activateOfficeMenu(page, 'File', 'Import', 'draw.io / diagrams.net…');
  return page.getByRole('dialog', { name: 'Import draw.io / diagrams.net' });
}
async function load(
  page: Page,
  input: string | Buffer,
  name = 'Campus.drawio',
) {
  await page.getByLabel('Local file', { exact: true }).setInputFiles({
    name,
    buffer: typeof input === 'string' ? Buffer.from(input) : input,
    mimeType: 'application/octet-stream',
  });
}
async function download(page: Page) {
  const result = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download project', exact: true })
    .click();
  return importProject(readFileSync((await (await result).path())!));
}
const confirm = (page: Page) =>
  page.getByRole('button', { name: 'Create and open project', exact: true });

test('formatted labels and block arrows survive conversion, with per-page loss notes', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const dialog = await open(page);
  await context.setOffline(true);
  const source = formatted.match(
    /<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/,
  )![0];
  await load(
    page,
    formatted.replace(source, packed(source)),
    'Workflow.drawio',
  );
  const count = dialog.locator('.drawio-count').filter({
    hasText: 'Shapes and connections with editable text formatting',
  });
  await expect(count.locator('b')).toHaveText('3');
  await page.evaluate(() => document.fonts.ready);
  const planBox = dialog
    .locator('.scene-rich-label > div')
    .filter({ hasText: 'Build' });
  await expect(planBox.locator('p')).toHaveText(['Plan', 'Build']);
  expect(
    await planBox.evaluate((box) => box.scrollHeight - box.clientHeight),
  ).toBeLessThanOrEqual(1);
  await expect(dialog.locator('option').first()).toHaveText('1 · Workflow');
  await expect(dialog.locator('.drawio-label-notes')).toHaveCount(0);
  await dialog.getByRole('combobox').selectOption('1');
  await expect(count).toHaveCount(0);
  await expect(dialog.locator('.drawio-label-notes p')).toHaveText([
    'Unsupported formatting and HTML tags are skipped.',
    'Hidden labels are skipped.',
    'Studio replaces unsupported fonts with local alternatives.',
  ]);
  await expect(dialog).not.toContainText('Private annotation');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const project = await download(page);
  const [workflow, notes] = project.documents[0].pages;
  expect(workflow.nodes.map((node) => node.kind)).toEqual([
    'manual-input',
    'document',
    'block-arrow-left',
  ]);
  const [plan, review] = workflow.nodes;
  expect(plan.content.text).toBe('Plan\nBuild');
  expect(plan.extensions[ELEMENT_KEY]).toMatchObject({
    style: { fontFamily: 'arial' },
  });
  expect(readRichText(plan)?.paragraphs[1].runs[0].style).toEqual({
    textColor: '#1d4ed8',
  });
  expect(readRichText(review)?.paragraphs[1].runs[0].style).toEqual({
    textDecoration: 'underline',
  });
  expect(readRichText(workflow.connections[0])?.paragraphs[0].runs).toEqual([
    { text: 'Draft', style: { fontStyle: 'italic' } },
    { text: ' 01', style: {} },
  ]);
  expect(notes.nodes.map((node) => node.content.text)).toEqual([
    'Local font',
    'Plain text',
    '',
  ]);
  expect(JSON.stringify(project)).not.toMatch(
    /Private annotation|Example Unavailable|<mark>/,
  );
});

test('separate captions keep inline and cell formatting without copying hidden text', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  await load(
    page,
    formatted.replace('html=1;exitX', 'html=1;align=left;exitX').replace(
      '</root>',
      `
    <mxCell id="caption" parent="submit" vertex="1" value="&lt;u&gt;Port&lt;/u&gt; A" style="edgeLabel;html=1;fontStyle=1;fontColor=#123456;align=right;"/>
    <mxCell id="plain" parent="submit" vertex="1" value="Next" style="edgeLabel;html=0;fontFamily=Georgia;fontSize=18;"/>
    <mxCell id="centered" parent="submit" vertex="1" value="&lt;div align=&quot;center&quot;&gt;End&lt;/div&gt;" style="edgeLabel;html=1;"/>
    <mxCell id="secret" parent="submit" vertex="1" value="Confidential" style="edgeLabel;html=0;noLabel=1;"/>
    </root>`,
    ),
  );
  await expect(dialog.locator('.drawio-label-notes p')).toHaveText([
    'Hidden labels are skipped.',
  ]);
  await expect(
    dialog
      .locator('.drawio-count')
      .filter({ hasText: 'editable text formatting' })
      .locator('b'),
  ).toHaveText('3');
  await confirm(page).click();
  const project = await download(page);
  const edge = project.documents[0].pages[0].connections[0];
  expect(readConnection(edge).label).toBe('Draft 01\nPort A\nNext\nEnd');
  const rich = readRichText(edge)!;
  expect(rich.paragraphs.map((p) => p.align)).toEqual([
    'left',
    'right',
    'left',
    'center',
  ]);
  expect(rich.paragraphs[1]).toMatchObject({
    align: 'right',
    runs: [
      {
        text: 'Port',
        style: {
          textColor: '#123456',
          fontWeight: 700,
          textDecoration: 'underline',
        },
      },
      {
        text: ' A',
        style: {
          textColor: '#123456',
          fontWeight: 700,
          textDecoration: 'none',
        },
      },
    ],
  });
  expect(rich.paragraphs[2].runs[0].style).toEqual({
    fontFamily: 'georgia',
    fontSize: 18,
  });
  expect(JSON.stringify(project)).not.toContain('Confidential');
});

test('previews internal page links and follows a shape and a connector deliberately after offline reopen', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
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
  const dialog = await open(page);
  await context.setOffline(true);
  const model = linked.match(/<mxGraphModel>[\s\S]*?<\/mxGraphModel>/g)![1];
  await load(page, linked.replace(model, packed(model)), 'Network.drawio');
  const pages = dialog.getByRole('combobox');
  const summary = dialog.locator('summary');
  await expect(summary).toHaveText('Page links · 2');
  await expect(dialog.locator('option')).toHaveText([
    '1 · Network',
    '2 · Office',
    '3 · Storage',
  ]);
  await summary.press('Enter');
  await expect(dialog.locator('li').first()).toContainText('west');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('page-links.png') });
  await dialog
    .getByRole('button', { name: 'Preview · 2 · Office' })
    .press('Enter');
  await expect(pages).toHaveValue('1');
  await expect(pages).toBeFocused();
  await expect(summary).toHaveText('Page links · 1');
  await summary.click();
  await expect(dialog.locator('li')).toContainText('uplink');
  await dialog.getByRole('button', { name: 'Preview · 1 · Network' }).click();
  await expect(pages).toHaveValue('0');
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const project = await download(page);
  const [network, office, storage] = project.documents[0].pages;
  for (const [owner, target] of [
    [network.nodes[1], office],
    [network.nodes[2], storage],
    [office.connections[0], network],
    [storage.nodes[0], network],
  ] as const)
    expect(elementLink(project, owner.id)).toEqual({
      state: 'ready',
      target: { type: 'page', pageId: target.id },
    });
  expect(JSON.stringify(project)).not.toContain('data:page');
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  const canvas = page.locator('.interactive-canvas');
  const node = canvas.locator(`[data-node-id="${network.nodes[1].id}"]`);
  const wire = canvas.locator(
    `[data-connection-id="${office.connections[0].id}"]`,
  );
  await node.click();
  await expect(node).toBeVisible();
  await canvas.press('Alt+Enter');
  await expect(wire).toBeVisible();
  await wire.click();
  await expect(wire).toBeVisible();
  await canvas.press('Alt+Enter');
  await expect(node).toBeVisible();
});

test('the link report and preview controls fit a narrow window at 200% UI scale', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 880 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ guiScale: 200 }),
    ),
  );
  await page.goto('/');
  const dialog = await open(page);
  const title = 'Office' + 'x'.repeat(120);
  await load(
    page,
    linked
      .replace('name="Office"', 'name="' + title + '"')
      .replace('id="west"', 'id="' + title + '"')
      .replace('target="west"', 'target="' + title + '"'),
    'Long-network-file.drawio',
  );
  await dialog.locator('summary').press('Enter');
  await page.evaluate(() => document.fonts.ready);
  const destination = dialog.getByRole('button', {
    name: 'Preview · 2 · ' + title,
  });
  await expect(destination).toBeVisible();
  for (const control of [
    destination,
    dialog.locator('.drawio-count').first(),
    dialog.locator('.drawio-links li > span').first(),
    confirm(page),
  ]) {
    expect(
      await control.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
    ).toBeGreaterThanOrEqual(23);
  }
  const overflow = await dialog.evaluate((root) =>
    [
      root,
      ...root.querySelectorAll(
        '.drawio-details,.drawio-review,.drawio-links li,.drawio-links button,.source-preview-tools,.dialog-actions',
      ),
    ]
      .filter((e) => e.scrollWidth > e.clientWidth + 1)
      .map((e) => e.className),
  );
  expect(overflow).toEqual([]);
  await destination.press('Enter');
  await expect(dialog.getByRole('combobox')).toHaveValue('1');
  await expect(dialog.getByRole('combobox')).toBeFocused();
});

test('appends links only within the new copy despite repeated IDs and titles and restores them on redo', async ({
  page,
}) => {
  await page.goto('/');
  const input = linked.replace('name="Office"', 'name="Storage"');
  const dialog = await open(page);
  await load(page, input);
  await confirm(page).click();
  await expect(dialog).toHaveCount(0);
  const original = (await download(page)).documents[0];
  await open(page);
  await load(page, png(input), 'Copy.png');
  await dialog.locator('summary').click();
  await expect(
    dialog.getByRole('button', { name: 'Preview · 2 · Storage' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Preview · 3 · Storage' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: /Append all pages to / }).click();
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  await expect(tabs).toHaveCount(6);
  const appended = (await download(page)).documents[0];
  expect(appended.actions.slice(0, 3)).toEqual(original.actions);
  expect(appended.actions).toHaveLength(6);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tabs).toHaveCount(3);
  expect((await download(page)).documents[0].actions).toEqual(original.actions);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(tabs).toHaveCount(6);
  const restored = await download(page);
  const doc = restored.documents[0];
  expect(doc.actions).toEqual(appended.actions);
  for (const offset of [0, 3]) {
    const [network, office, storage] = doc.pages.slice(offset);
    expect(elementLink(restored, network.nodes[1].id)).toMatchObject({
      target: { pageId: office.id },
    });
    expect(elementLink(restored, network.nodes[2].id)).toMatchObject({
      target: { pageId: storage.id },
    });
    expect(elementLink(restored, office.connections[0].id)).toMatchObject({
      target: { pageId: network.id },
    });
  }
});

test('reports unsafe, missing and ambiguous links without exposing or following their sources', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const events: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('example.invalid')) events.push(request.url());
  });
  page.on('popup', () => events.push('popup'));
  page.on('framenavigated', () => events.push('navigation'));
  const targets = [
    'https://example.invalid/x',
    'javascript:window.infected=1',
    'data:action/json,{}',
    'data:page/id,Network',
    'data:page/id,%6Eetwork',
    'data:page/id,network#1',
    ' data:page/id,network',
    'data:page/id,',
    '',
  ];
  const input = `<mxfile><diagram id="network" name="Network"><mxGraphModel background="#fff"><root>
    <mxCell id="mxGraphModel" link="data:page/id,network"/>
    <mxCell id="1" parent="mxGraphModel" link="data:page/id,network"/>
    <object id="conflict" link="data:page/id,network"><mxCell parent="1" link="https://example.invalid" vertex="1"><mxGeometry width="30" height="30"/></mxCell></object>
    <mxCell id="self" parent="1" link="data:page/id,network" vertex="1"><mxGeometry width="40" height="20"/></mxCell>
    ${targets.map((link, i) => `<mxCell id="bad-${i}" parent="1" vertex="1" link="${link}"><mxGeometry x="${i * 50}" width="20" height="20"/></mxCell>`).join('')}
  </root></mxGraphModel></diagram></mxfile>`;
  await load(page, input);
  await expect(dialog.locator('summary')).toHaveText('Page links · 1');
  await expect(
    dialog
      .locator('.drawio-count')
      .filter({ hasText: 'Skipped links' })
      .locator('b'),
  ).toHaveText(String(targets.length + 3));
  await expect(dialog.locator('li code')).toHaveText([
    ...Array(targets.length + 3).fill('link'),
    'background',
  ]);
  await expect(dialog.locator('li').nth(-2)).toHaveText('mxGraphModel · link');
  await expect(dialog.locator('li').last()).toHaveText(
    '<mxGraphModel …> · background',
  );
  await expect(dialog).not.toContainText(
    /example\.invalid|javascript:|data:action/,
  );
  await confirm(page).click();
  const project = await download(page);
  const doc = project.documents[0];
  expect(doc.actions).toHaveLength(1);
  expect(elementLink(project, doc.pages[0].nodes[1].id)).toMatchObject({
    target: { pageId: doc.pages[0].id },
  });
  expect(JSON.stringify(project)).not.toMatch(
    /example\.invalid|infected|data:page|data:action/,
  );
  expect(await page.evaluate(() => 'infected' in window)).toBe(false);
  expect(events).toEqual([]);
});

test('offline mixed pages retain geometry, reused IDs, group offsets, layers, styles, anchors and free ends through editing and native export', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const dialog = await open(page);
  await context.setOffline(true);
  await load(page, mixed);
  await expect(confirm(page)).toBeEnabled();
  await expect(dialog.locator('[data-node-id]')).toHaveCount(4);
  await expect(dialog.locator('[data-connection-id]')).toHaveCount(3);
  await expect(dialog.locator('ul')).toContainText('group');
  if (process.env.KOXORA_CAPTURE)
    await page.screenshot({ path: info.outputPath('drawio.png') });
  await dialog.getByRole('combobox').selectOption('1');
  await expect(dialog.locator('[data-node-id]')).toHaveCount(1);
  await confirm(page).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const project = await download(page);
  const [first, second] = project.documents[0].pages;
  expect(project.documents[0].pages.map((p) => p.title)).toEqual([
    'Campus · Köln',
    'Backup',
  ]);
  expect(first.nodes.length).toBe(5);
  expect(first.size).toEqual({ width: 1169, height: 827 });
  expect(first.layers[1].parentId).toBe(first.layers[0].id);
  expect(first.layers[2]).toMatchObject({
    title: 'Archive',
    locked: true,
    visible: false,
  });
  expect(first.nodes[4].geometry.rotation).toBe(30);
  expect(first.nodes[0]).toMatchObject({
    kind: 'rounded-rectangle',
    geometry: { x: 120, y: 260, width: 144, height: 76 },
    content: { text: 'LAN\n10 Gbit/s' },
  });
  expect(first.nodes[0].extensions[ELEMENT_KEY]).toMatchObject({
    style: { fill: '#dbeafe', fontSize: 16 },
  });
  const lan = readRichText(first.nodes[0]);
  expect(lan?.paragraphs).toEqual([
    { align: 'center', runs: [{ text: 'LAN', style: { fontWeight: 700 } }] },
    { align: 'center', runs: [{ text: '10 Gbit/s', style: {} }] },
  ]);
  expect(first.nodes[1].kind).toBe('diamond');
  expect(first.nodes[2].kind).toBe('database');
  expect(first.connections[0]).toMatchObject({
    sourceId: first.nodes[0].id,
    targetId: first.nodes[1].id,
  });
  expect(readConnection(first.connections[0])).toMatchObject({
    sourceAnchor: { x: 1, y: 0.5 },
    targetAnchor: { x: 0, y: 0.5 },
    targetMarker: 'triangle',
  });
  expect(first.connections[1].waypoints).toContainEqual({ x: 535, y: 298 });
  expect(first.connections[1].waypoints).toHaveLength(2);
  expect(readConnection(first.connections[1]).routing).toBe('orthogonal');
  expect(readConnection(first.connections[2])).toMatchObject({
    lineStyle: 'dashed',
    label: 'VPN',
  });
  expect(second.nodes[0].content.text).toBe('نسخة احتياطية');
  expect(second.nodes[0].id).not.toBe(first.nodes[0].id);
  expect(second.connections[0]).toMatchObject({
    sourceId: second.nodes[0].id,
    targetPoint: { x: 280, y: 48 },
  });
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  const code = page.getByRole('textbox', { name: 'Page code', exact: true });
  const source = JSON.parse(await code.inputValue());
  source.shapes[0].x += 20;
  source.shapes[0].richText.paragraphs[0].runs[0].text = 'LAN II';
  await code.fill(JSON.stringify(source));
  await expect(page.locator('.interactive-canvas')).toContainText('LAN II');
  const edited = (await download(page)).documents[0].pages[0].nodes[0];
  expect(readRichText(edited)?.paragraphs[0].runs[0]).toEqual({
    text: 'LAN II',
    style: { fontWeight: 700 },
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.interactive-canvas')).not.toContainText('LAN II');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await page.reload();
  await page
    .getByRole('button', { name: 'Open project', exact: true })
    .first()
    .click();
  await expect(page.locator('.interactive-canvas')).toContainText('Firewall');
  expect(
    readRichText((await download(page)).documents[0].pages[0].nodes[0]),
  ).toEqual(lan);
});
test('bare models never follow active content and cancel leaves the current project alone', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const title = page.getByRole('textbox', {
    name: 'Project name',
    exact: true,
  });
  await title.fill('Original');
  await title.press('Enter');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const before = await title.inputValue();
  const dialog = await open(page);
  const requests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('example.invalid')) requests.push(req.url());
  });
  const input = models[0]
    .replace(
      'LAN',
      '&lt;img src=&quot;https://example.invalid/x&quot; onerror=&quot;window.infected=1&quot;&gt;OK',
    )
    .replace('cloud;', 'shape=image;image=https://example.invalid/x;');
  await load(page, input);
  await expect(confirm(page)).toBeEnabled();
  await expect(dialog).toContainText('image');
  await expect(
    dialog.locator(
      'svg img,svg image,svg script,svg [onerror],svg [src],svg foreignObject:not(.scene-rich-label)',
    ),
  ).toHaveCount(0);
  const nativeLabel = dialog.locator('svg foreignObject.scene-rich-label');
  await expect(nativeLabel).toHaveCount(1);
  await expect(nativeLabel.locator('*:not(div,p,span)')).toHaveCount(0);
  await expect(nativeLabel.locator('div > p > span')).toHaveText([
    'OK',
    '10 Gbit/s',
  ]);
  expect(await nativeLabel.evaluate((e) => e.outerHTML)).not.toMatch(
    /example\.invalid|infected/,
  );
  await dialog.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(title).toHaveValue(before);
  await open(page);
  await load(page, input);
  await confirm(page).click();
  const project = await download(page);
  expect(JSON.stringify(project)).not.toContain('example.invalid');
  expect(project.documents[0].pages[0].nodes[0].content.text).toBe(
    'OK\n10 Gbit/s',
  );
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => 'infected' in window)).toBe(false);
});
function chunk(type: string, data: Buffer) {
  const header = Buffer.alloc(4),
    tail = Buffer.alloc(4);
  const body = Buffer.concat([Buffer.from(type), data]);
  header.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([header, body, tail]);
}
function png(source?: string) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    ...(source
      ? [
          chunk(
            'zTXt',
            Buffer.concat([
              Buffer.from('mxfile\0\0'),
              deflateSync(encodeURIComponent(source)),
            ]),
          ),
        ]
      : []),
    chunk('IDAT', deflateSync(Buffer.alloc(5))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
test('extracts editable SVG and compressed PNG metadata, rejects plain images, conflicting payloads and corrupt checksums', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const content = campus
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;');
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" content="' +
    content +
    '"><script>window.infected=1</script></svg>';
  for (const [name, input] of [
    ['Campus.drawio.svg', svg],
    ['Campus.drawio.png', png(mixed)],
  ] as const) {
    await load(page, input, name);
    await expect(dialog.locator('[data-node-id]')).toHaveCount(4);
    await expect(dialog.getByRole('option')).toHaveCount(2);
    await expect(confirm(page)).toBeEnabled();
    await load(page, '<svg/>', 'plain.svg');
    await expect(dialog.getByRole('alert')).toContainText(
      'no supported editable diagram',
    );
    await expect(confirm(page)).toBeDisabled();
  }
  const corrupt = png(campus);
  corrupt[50] ^= 1;
  for (const input of [
    png(),
    corrupt,
    svg.replace(
      '<script>',
      '<metadata>' + encodeURIComponent(campus) + '</metadata><script>',
    ),
  ]) {
    await load(page, input);
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(confirm(page)).toBeDisabled();
  }
  expect(await page.evaluate(() => 'infected' in window)).toBe(false);
});
test('rejects invalid XML, ambiguous IDs and endpoints, cycles, nested DTD and excessive expansion without saving', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const dtd =
    '<!DOCTYPE mxGraphModel [<!ENTITY ext SYSTEM "https://example.invalid/x">]>';
  const bad = [
    dtd + models[0],
    campus.replace(models[1], packed(dtd + models[1])),
    campus.replace('id="db"', 'id="lan"'),
    campus.replace('source="wan"', 'source="missing"'),
    campus.replace(
      'id="group" value="" style="group;" vertex="1" parent="1"',
      'id="group" value="" style="group;" vertex="1" parent="lan"',
    ),
    campus.replace('width="144"', 'width="NaN"'),
    campus.replace(models[1], '***'),
    campus.replace(models[1], packed('x'.repeat(500000))),
    '<mxfile>' + '<diagram/>'.repeat(33) + '</mxfile>',
    'x'.repeat(2 * 1024 * 1024 + 1),
  ];
  for (const input of bad) {
    await load(page, input);
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(confirm(page)).toBeDisabled();
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('back edges, connector captions and source stacking survive a native round trip', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const input = models[1]
    .replace(
      '<mxGraphModel>',
      '<mxGraphModel background="#ffffff" pageScale="2">',
    )
    .replace(
      '</root>',
      `
  <mxCell id="loop" source="lan" target="lan" parent="1" edge="1" value="Backup"><mxGeometry relative="1" as="geometry"/></mxCell>
  <mxCell id="caption" vertex="1" style="edgeLabel;html=1" value="100 Mbit/s" parent="loop"><mxGeometry relative="1" as="geometry"/></mxCell>
  </root>`,
    );
  await load(page, input);
  await expect(confirm(page)).toBeEnabled();
  for (const name of ['pageScale', 'background', 'loop', 'edgeLabel'])
    await expect(dialog.locator('ul')).toContainText(name);
  await confirm(page).click();
  const first = (await download(page)).documents[0].pages[0];
  const [floating, loop] = first.connections;
  expect(loop.waypoints).toHaveLength(2);
  expect(loop.sourceId).toBe(loop.targetId);
  expect(readConnection(loop).label).toBe('Backup\n100 Mbit/s');
  expect(first.extensions['org.koxora.stacking']).toMatchObject({
    ids: [first.nodes[0].id, floating.id, loop.id],
  });
});
test('depth and transformed coordinate limits apply in either source order', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  const groups = Array.from(
    { length: 30 },
    (_, i) =>
      `<mxCell id="g${i}" style="group" vertex="1" parent="${i ? 'g' + (i - 1) : '1'}"><mxGeometry width="150" height="100" as="geometry"/></mxCell>`,
  );
  for (const input of [
    models[1].replace('</root>', groups.join('') + '</root>'),
    models[1].replace('</root>', groups.reverse().join('') + '</root>'),
    models[0]
      .replace('width="590"', 'width="1000000"')
      .replace('x="0" y="100"', 'relative="1" x="1000000" y="100"'),
  ]) {
    await load(page, input);
    await expect(dialog.getByRole('alert')).toContainText('smaller diagram');
    await expect(confirm(page)).toBeDisabled();
  }
});

test('append both pages to the open document with one undo, then reject a stale destination', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const tabs = page.locator('.workbook-sheet-tabs [role=tab]');
  const saved = page.locator('.save-status');
  await expect(saved).toHaveText('Saved on this device');
  const dialog = await open(page);
  await load(page, campus);
  const append = dialog.getByRole('button', { name: /Append all pages to / });
  await expect(append).toBeEnabled();
  await append.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(tabs).toHaveCount(3);
  await expect(tabs.nth(1)).toContainText('Campus · Köln');
  await expect(tabs.nth(2)).toContainText('Backup');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tabs).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(tabs).toHaveCount(3);
  const copied = (await download(page)).documents[0].pages[1].nodes[0];
  expect(readRichText(copied)?.paragraphs[0].runs[0].style).toEqual({
    fontWeight: 700,
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tabs).toHaveCount(1);
  await expect(saved).toHaveText('Saved on this device');
  await open(page);
  await load(page, campus);
  await expect(append).toBeEnabled();
  const other = await context.newPage();
  await other.goto('/');
  await other
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  const title = other.getByRole('textbox', {
    name: 'Project name',
    exact: true,
  });
  await title.fill('Later version');
  await title.press('Enter');
  await expect(other.locator('.save-status')).toHaveText(
    'Saved on this device',
  );
  await append.click();
  await expect(dialog.getByRole('alert')).toContainText('changed elsewhere');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(tabs).toHaveCount(1);
  await other.reload();
  await other
    .getByRole('button', { name: 'Open project', exact: true })
    .click();
  await expect(title).toHaveValue('Later version');
  await expect(other.locator('.workbook-sheet-tabs [role=tab]')).toHaveCount(1);
});
test('orthogonal hints produce visible right angles and hidden captions stay out of public labels', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await open(page);
  await load(
    page,
    `<mxGraphModel><root>
  <mxCell id="0"/><mxCell id="1" parent="0"/>
  <mxCell id="a" parent="1" vertex="1" value="Internal" style="noLabel=1"><mxGeometry x="20" y="10" width="100" height="40"/></mxCell>
  <mxCell id="b" parent="1" vertex="1" value="Hidden" style="textOpacity=0.0"><mxGeometry x="250" y="80" width="100" height="40"/></mxCell>
  <mxCell id="line" parent="1" edge="1" source="a" target="b" style="edgeStyle=orthogonalEdgeStyle;"><mxGeometry relative="1"><Array as="points"><mxPoint x="170" y="40"/></Array></mxGeometry></mxCell>
  <mxCell id="extra" parent="line" vertex="1" style="edgeLabel" visible="0" value="Private note"><mxGeometry relative="1"/></mxCell>
  <mxCell id="more" parent="line" vertex="1" style="edgeLabel;opacity=0.0" value="Hidden"/>
  <mxCell id="css" parent="line" vertex="1" style="edgeLabel;html=1" value="&lt;span style=&quot;display:none&quot;&gt;Hidden&lt;/span&gt;"/>
  <mxCell id="alpha" parent="line" vertex="1" style="edgeLabel;html=1" value="&lt;span style=&quot;color:rgba(0,0,0,0)&quot;&gt;Suppressed&lt;/span&gt;"/>
  <mxCell id="loop" parent="1" edge="1" source="a" target="a" style="edgeStyle=orthogonalEdgeStyle;"/>
  <mxCell id="g" parent="1" vertex="1" style="group" collapsed="1"><mxGeometry width="150" height="100"/></mxCell>
  <mxCell id="inner" parent="g" vertex="1" value="Collapsed"><mxGeometry width="110" height="50"/></mxCell>
  </root></mxGraphModel>`,
  );
  await expect(dialog.locator('ul')).toContainText('hiddenLabel');
  await confirm(page).click();
  const converted = (await download(page)).documents[0].pages[0];
  expect(JSON.stringify(converted)).not.toContain('Suppressed');
  const scene = buildScene(converted);
  expect(scene.nodes).toHaveLength(2);
  expect(scene.nodes.map((node) => node.label)).toEqual(['', '']);
  expect(scene.connections).toHaveLength(2);
  for (const edge of scene.connections) {
    expect(edge.label).toBe('');
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1],
        b = edge.points[i];
      expect(Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6).toBe(
        true,
      );
    }
  }
  expect(scene.connections[1].points).not.toContainEqual({ x: 70, y: 30 });
});

test('a failed append keeps the candidate, reports storage failure and leaves Undo unchanged', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const dialog = await open(page);
  await load(page, campus);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (this.name === 'projects' && typeof key === 'string')
        throw new DOMException('Full', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await dialog.getByRole('button', { name: /Append all pages to / }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Local storage or file access failed',
  );
  await expect(dialog.locator('[data-node-id]')).toHaveCount(4);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.workbook-sheet-tabs [role=tab]')).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();
});

test('Show in JSON distinguishes a device-local port from a shape alias on an imported page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await open(page);
  await load(page, mixed);
  await confirm(page).click();
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  const picker = page.getByLabel('Diagram element', { exact: true });
  if (!(await picker.isVisible()))
    await page.getByRole('button', { name: 'Objects', exact: true }).click();
  await page.getByRole('tab', { name: 'Editor', exact: true }).click();
  const code = page.getByRole('textbox', { name: 'Page code' });
  const model = JSON.parse(await code.inputValue());
  const first = model.shapes[0];
  first.network = { version: 1, ports: [{ id: 'lab', name: 'SFP 1' }] };
  model.shapes.push({
    id: 'lab',
    kind: 'rectangle',
    layer: first.layer,
    text: 'Laboratory',
    x: 800,
    y: 180,
    width: 120,
    height: 90,
    rotation: 0,
  });
  await code.fill(JSON.stringify(model));
  await expect(code).toHaveAttribute('aria-invalid', 'false');
  const search = page.getByRole('searchbox', { name: 'Search objects' });
  await search.fill('Laboratory');
  await search.press('Enter');
  await page.getByRole('button', { name: 'Show in JSON' }).press('Enter');
  const active = page.locator('.source-mirror .source-active');
  await expect(active).toContainText('"id": "lab"');
  await expect(active.locator('+ div')).toContainText('"layer"');
});
