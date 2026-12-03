import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  applyEdit,
  applyWorkbook,
  DEFAULT_CONNECTION,
  readRichText,
  selectPage,
  type EditCommand,
} from '../../packages/editor-core/src/index';
import {
  createProject,
  exportProject,
  importProject,
  type Project,
} from '../../packages/project/src/index';

const now = '2026-11-30T12:00:00.000Z';
const id = () => crypto.randomUUID();
const imagePageTitle = 'Review diagram';
const richLabel = 'Strong <plan> & Café 🚀';
const connectorLabel = 'Visible connector across two lines';
const linkUrl = 'https://example.com/reference';

function messagesFor(locale: 'en' | 'de'): Record<string, string> {
  return JSON.parse(
    readFileSync(`packages/i18n/src/locales/${locale}.json`, 'utf8'),
  );
}

function svgFixture() {
  let project = createProject('Page image review', id, now);
  const documentId = project.documents[0].id;
  const firstPage = project.documents[0].pages[0];
  project = applyEdit(
    project,
    documentId,
    firstPage.id,
    {
      type: 'insert',
      id: id(),
      kind: 'rectangle',
      layerId: firstPage.layers[0].id,
      position: { x: 0, y: 0 },
      text: 'Other page only',
    },
    now,
  );
  project = applyWorkbook(
    project,
    { type: 'newPage', documentId, title: imagePageTitle },
    id,
    now,
  );
  const model = project.documents[0].pages[1];
  const richId = id();
  const farId = id();
  const hiddenId = id();
  const visibleLayer = model.layers[0].id;
  const richGeometry = {
    x: -200,
    y: -60,
    width: 330,
    height: 100,
    rotation: 0,
  };
  const farGeometry = {
    x: 2400,
    y: -120,
    width: 120,
    height: 60,
    rotation: 15,
  };
  const commands: EditCommand[] = [
    {
      type: 'insert',
      id: richId,
      kind: 'rectangle',
      layerId: visibleLayer,
      position: richGeometry,
      geometry: richGeometry,
    },
    {
      type: 'richText',
      id: richId,
      value: {
        version: 1,
        paragraphs: [
          {
            align: 'center',
            runs: [
              { text: 'Strong ', style: { fontWeight: 700 } },
              { text: '<plan> & Café 🚀', style: { fontStyle: 'italic' } },
            ],
          },
        ],
      },
    },
    {
      type: 'link',
      id: richId,
      link: { target: { type: 'url', url: linkUrl }, actionId: id() },
    },
    {
      type: 'insert',
      id: farId,
      kind: 'rectangle',
      layerId: visibleLayer,
      position: farGeometry,
      geometry: farGeometry,
      text: 'Locked far away',
    },
    {
      type: 'insert',
      id: hiddenId,
      kind: 'rectangle',
      layerId: visibleLayer,
      position: { x: 6000, y: 3500 },
      text: 'Hidden layer only',
    },
    {
      type: 'connect',
      id: id(),
      sourceId: richId,
      targetId: farId,
      layerId: visibleLayer,
      options: { ...DEFAULT_CONNECTION, label: connectorLabel },
    },
  ];
  for (const command of commands)
    project = applyEdit(project, documentId, model.id, command, now);

  const selected = project.documents[0].pages[1];
  const lockedLayer = id();
  const hiddenLayer = id();
  selected.layers.push(
    {
      id: lockedLayer,
      title: 'Locked',
      visible: true,
      locked: true,
      extensions: {},
    },
    {
      id: hiddenLayer,
      title: 'Hidden',
      visible: false,
      locked: false,
      extensions: {},
    },
  );
  selected.nodes.find((node) => node.id === farId)!.layerId = lockedLayer;
  selected.nodes.find((node) => node.id === hiddenId)!.layerId = hiddenLayer;

  return {
    project: selectPage(project, documentId, firstPage.id),
    selected,
    richId,
    farId,
    farGeometry,
  };
}

async function openProject(
  page: Page,
  messages: Record<string, string>,
  project: Project,
) {
  await page.goto('/');
  await page
    .getByRole('button', { name: messages['project.import'], exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel(messages['project.import'], { exact: true })
    .setInputFiles({
      name: 'images.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
}

async function openImageDialog(page: Page, messages: Record<string, string>) {
  const file = messages['office.menu.file'];
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: file, exact: true })
    .press('Enter');
  await page
    .getByRole('menu', { name: file, exact: true })
    .getByRole('menuitem', {
      name: messages['diagramExport.menu'],
      exact: true,
    })
    .press('Enter');
  const dialog = page.getByRole('dialog', {
    name: messages['diagramExport.title'],
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function exportImage(
  page: Page,
  dialog: Locator,
  messages: Record<string, string>,
  format: 'svg' | 'png',
) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog
      .getByRole('button', {
        name: messages['diagramExport.confirm'],
        exact: true,
      })
      .click(),
  ]);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.notification[role="status"]')).toHaveCount(0);
  expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`));
  return readFileSync((await download.path())!);
}

test('SVG exports the full active page with styled text and keeps the native project intact', async ({
  page,
}) => {
  const messages = messagesFor('en');
  const fixture = svgFixture();
  await page.setViewportSize({ width: 1440, height: 900 });
  await openProject(page, messages, fixture.project);

  const tab = page.getByRole('tab', { name: imagePageTitle, exact: true });
  await expect(tab).toHaveAttribute('aria-selected', 'false');
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.locator(`.interactive-canvas [data-node-id="${fixture.richId}"]`),
  ).toHaveCount(1);
  await expect(
    page.locator(`.interactive-canvas [data-node-id="${fixture.farId}"]`),
  ).toHaveCount(0);

  const dialog = await openImageDialog(page, messages);
  await expect(dialog.getByText(imagePageTitle, { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(messages['diagramExport.warning.richText'], {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dialog.getByText(messages['diagramExport.warning.content'], {
      exact: true,
    }),
  ).toBeVisible();
  const source = (await exportImage(page, dialog, messages, 'svg')).toString(
    'utf8',
  );
  const svg = await page.evaluate((source) => {
    const document = new DOMParser().parseFromString(source, 'image/svg+xml');
    const root = document.documentElement;
    const elements = [...root.querySelectorAll('*')];
    const ids = new Set(elements.map((element) => element.getAttribute('id')));
    return {
      valid: document.querySelector('parsererror') === null,
      namespace: root.namespaceURI,
      view: root.getAttribute('viewBox')?.split(' ').map(Number),
      titles: [...root.querySelectorAll('title')].map(
        (element) => element.textContent,
      ),
      text: [...root.querySelectorAll('text')].map((element) => ({
        value: element.textContent,
        weight: element.getAttribute('font-weight'),
        style: element.getAttribute('font-style'),
      })),
      connectorLines: [
        ...root.querySelectorAll('text[paint-order="stroke"]'),
      ].map((element) => Number(element.getAttribute('y'))),
      localClips: [...root.querySelectorAll('[clip-path]')].every((element) => {
        const clip = /^url\(#(.+)\)$/.exec(
          element.getAttribute('clip-path') ?? '',
        );
        return !!clip && ids.has(clip[1]);
      }),
      unsafeElements: root.querySelectorAll(
        'a, script, foreignObject, style, image',
      ).length,
      unsafeAttributes: elements.flatMap((element) =>
        [...element.attributes]
          .filter(({ name }) =>
            /^(?:on|data-)|href|^(?:class|style)$/i.test(name),
          )
          .map(({ name }) => name),
      ),
    };
  }, source);
  expect(svg.valid).toBe(true);
  expect(svg.namespace).toBe('http://www.w3.org/2000/svg');
  expect(svg.titles[0]).toBe(imagePageTitle);
  expect(svg.titles).toEqual(
    expect.arrayContaining([richLabel, 'Locked far away', connectorLabel]),
  );
  expect(source).not.toContain('Other page only');
  expect(source).not.toContain('Hidden layer only');
  expect(source).not.toContain(linkUrl);
  expect(source).not.toContain('var(--');
  expect(source).not.toContain('selection-overlay');
  expect(svg.localClips).toBe(true);
  expect(svg.unsafeElements).toBe(0);
  expect(svg.unsafeAttributes).toEqual([]);
  const [x, , width] = svg.view!;
  expect(x).toBeLessThan(-200);
  expect(x + width).toBeGreaterThan(
    fixture.farGeometry.x + fixture.farGeometry.width,
  );
  expect(x + width).toBeLessThan(6000);
  expect(svg.text).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ value: 'Strong ', weight: '700' }),
      expect.objectContaining({ value: '<plan> & Café 🚀', style: 'italic' }),
    ]),
  );
  expect(svg.connectorLines).toHaveLength(2);
  expect(svg.connectorLines[1]).toBeGreaterThan(svg.connectorLines[0]);

  const [archive] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: messages['project.export'], exact: true })
      .click(),
  ]);
  expect(archive.suggestedFilename()).toMatch(/\.koxora$/);
  const reopened = await importProject(
    new Uint8Array(readFileSync((await archive.path())!)),
  );
  expect(reopened.manifest.projectId).toBe(fixture.project.manifest.projectId);
  expect(reopened.documents[0].pages).toHaveLength(2);
  expect(reopened.documents[0].actions).toEqual(
    fixture.project.documents[0].actions,
  );
  const savedPage = reopened.documents[0].pages.find(
    (model) => model.id === fixture.selected.id,
  )!;
  expect(savedPage.layers).toEqual(fixture.selected.layers);
  expect(savedPage.nodes).toEqual(fixture.selected.nodes);
  expect(savedPage.connections).toEqual(fixture.selected.connections);
  expect(
    readRichText(savedPage.nodes.find((node) => node.id === fixture.richId)!),
  ).toBeDefined();
});

test('tree mind map SVG defines clips and positions plain labels independently', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ locale: 'de' }),
    ),
  );
  await page.goto('/');
  await page
    .locator('.start-actions')
    .getByRole('button', { name: messages['templates.heading'], exact: true })
    .click();
  await page
    .locator('.template-card')
    .filter({
      has: page.getByRole('heading', {
        name: messages['templates.mindmap-tree.title'],
        exact: true,
      }),
    })
    .getByRole('button', { name: messages['templates.use'], exact: true })
    .click();
  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );

  const dialog = await openImageDialog(page, messages);
  const source = (await exportImage(page, dialog, messages, 'svg')).toString(
    'utf8',
  );
  const exported = await page.evaluate((source) => {
    const root = new DOMParser().parseFromString(
      source,
      'image/svg+xml',
    ).documentElement;
    const definitions = root.querySelector(':scope > defs');
    const clips = [...root.querySelectorAll('clipPath')];
    return {
      clipCount: clips.length,
      clipsInDefs: clips.every((clip) => clip.parentElement === definitions),
      lines: [...root.querySelectorAll('text')].map((line) => ({
        value: line.textContent,
        x: line.getAttribute('x'),
        y: Number(line.getAttribute('y')),
      })),
    };
  }, source);
  expect(exported.clipCount).toBe(10);
  expect(exported.clipsInDefs).toBe(true);
  expect(exported.lines).toHaveLength(11);
  const [first, second] = exported.lines.filter(({ value }) =>
    ['Personen und', 'Rollen'].includes(value ?? ''),
  );
  expect(first).toMatchObject({ value: 'Personen und', x: '95' });
  expect(second).toMatchObject({ value: 'Rollen', x: '95' });
  expect(second.y - first.y).toBe(20);
});

async function samplePng(page: Page, bytes: Buffer) {
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const samples = await page.evaluate(
    async (url) => {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () =>
          reject(new Error('Downloaded PNG could not be decoded'));
        image.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixel = (x: number, y: number) => [
        ...context.getImageData(x, y, 1, 1).data,
      ];
      return {
        width: canvas.width,
        height: canvas.height,
        corner: pixel(0, 0),
        center: pixel(
          Math.floor(canvas.width / 2),
          Math.floor(canvas.height / 2),
        ),
      };
    },
    `data:image/png;base64,${bytes.toString('base64')}`,
  );
  expect(samples.width).toBe(width);
  expect(samples.height).toBe(height);
  return samples;
}

test('German compact PNG export doubles resolution and preserves transparent and opaque pixels', async ({
  page,
}) => {
  const messages = messagesFor('de');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({
        locale: 'de',
        guiScale: 200,
        theme: 'dark',
      }),
    ),
  );
  await page.setViewportSize({ width: 390, height: 650 });
  let project = createProject('PNG-Prüfung', id, now);
  const documentId = project.documents[0].id;
  const model = project.documents[0].pages[0];
  const nodeId = id();
  project = applyEdit(
    project,
    documentId,
    model.id,
    {
      type: 'insert',
      id: nodeId,
      kind: 'rectangle',
      layerId: model.layers[0].id,
      position: { x: 0, y: 0 },
      text: '',
    },
    now,
  );
  project = applyEdit(
    project,
    documentId,
    model.id,
    {
      type: 'format',
      ids: [nodeId],
      patch: { fill: '#1269d3' },
    },
    now,
  );
  await openProject(page, messages, project);

  const choosePng = async () => {
    const dialog = await openImageDialog(page, messages);
    await dialog
      .getByRole('combobox', {
        name: messages['diagramExport.format'],
        exact: true,
      })
      .selectOption('png');
    return dialog;
  };
  const transparent = await choosePng();
  const one = await samplePng(
    page,
    await exportImage(page, transparent, messages, 'png'),
  );
  expect(one.corner).toEqual([0, 0, 0, 0]);
  expect(one.center).toEqual([18, 105, 211, 255]);

  const opaque = await choosePng();
  await opaque
    .getByRole('combobox', {
      name: messages['diagramExport.background'],
      exact: true,
    })
    .selectOption('page');
  await opaque
    .getByRole('combobox', {
      name: messages['diagramExport.scale'],
      exact: true,
    })
    .selectOption('2');
  const dimensions = messages['diagramExport.dimensions']
    .replace('{width}', String(one.width * 2))
    .replace('{height}', String(one.height * 2));
  await expect(opaque.getByText(dimensions, { exact: true })).toBeVisible();
  const two = await samplePng(
    page,
    await exportImage(page, opaque, messages, 'png'),
  );
  expect({ width: two.width, height: two.height }).toEqual({
    width: one.width * 2,
    height: one.height * 2,
  });
  expect(two.corner).toEqual([11, 14, 26, 255]);
  expect(two.center).toEqual(one.center);
});
