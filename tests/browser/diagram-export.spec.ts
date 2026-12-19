import { hideProperties } from './canvas-layout';
import { expect, test, type Locator, type Page } from './download-test';
import { readFileSync } from 'node:fs';
import {
  applyEdit,
  applyWorkbook,
  DEFAULT_CONNECTION,
  readRichText,
  resolveAppearance,
  selectPage,
  type EditCommand,
} from '../../packages/editor-core/src/index';
import {
  createProject,
  exportProject,
  importProject,
  type Project,
} from '../../packages/project/src/index';
import { activateOfficeMenu } from './office-menu-path';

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
  await activateOfficeMenu(
    page,
    messages['office.menu.file'],
    messages['diagramExport.menu'],
  );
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
  extension: 'svg' | 'png' | 'jpg',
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
  expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${extension}$`));
  return readFileSync((await download.path())!);
}

test('a shape without fill keeps its outline through editing, SVG export and reopening', async ({
  page,
}) => {
  const messages = messagesFor('en');
  const project = createProject('Outline frame', id, now);
  const document = project.documents[0];
  const sheet = document.pages[0];
  const frameId = id();
  const frame = applyEdit(
    project,
    document.id,
    sheet.id,
    {
      type: 'insert',
      kind: 'rectangle',
      id: frameId,
      layerId: sheet.layers[0].id,
      position: { x: 0, y: 0 },
      text: 'Frame',
    },
    now,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await openProject(
    page,
    messages,
    applyEdit(
      frame,
      document.id,
      sheet.id,
      {
        type: 'format',
        ids: [frameId],
        patch: {
          fill: '#e4ac73',
          stroke: '#13579b',
          strokeWidth: 3,
          opacity: 0.6,
        },
      },
      now,
    ),
  );
  const shape = page.locator(`[data-node-id="${frameId}"] .scene-node`);
  const selectFormat = async () => {
    if (!(await page.locator('.objects-panel').isVisible()))
      await page.getByRole('button', { name: 'Objects', exact: true }).click();
    await page
      .getByLabel('Diagram element', { exact: true })
      .selectOption(frameId);
    const properties = page.getByRole('region', {
      name: 'Element properties',
      exact: true,
    });
    await properties.getByRole('tab', { name: 'Format', exact: true }).click();
    return properties;
  };
  const format = await selectFormat();
  const noFill = format.getByRole('button', { name: 'No fill', exact: true });
  await expect(noFill).toHaveAttribute('aria-pressed', 'false');
  await noFill.click();
  await expect(noFill).toHaveAttribute('aria-pressed', 'true');
  await expect(shape).toHaveAttribute('fill', 'none');
  await expect(shape).toHaveAttribute('stroke', '#13579b');
  await expect(shape).toHaveAttribute('stroke-width', '3');
  await expect(shape).toHaveAttribute('opacity', '0.6');
  await shape.click({ button: 'right', position: { x: 28, y: 22 } });
  await expect(page.locator('.interactive-canvas')).toHaveAttribute(
    'data-selection',
    JSON.stringify([frameId]),
  );
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(shape).toHaveAttribute('fill', '#e4ac73');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(shape).toHaveAttribute('fill', 'none');
  await selectFormat();
  await noFill.click();
  await expect(noFill).toHaveAttribute('aria-pressed', 'false');
  await expect(shape).not.toHaveAttribute('fill', 'none');
  await noFill.click();
  const image = await openImageDialog(page, messages);
  const source = (await exportImage(page, image, messages, 'svg')).toString(
    'utf8',
  );
  const exportedOutline = await page.evaluate((source) => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    const outline = svg.querySelector('[stroke="#13579b"][stroke-width="3"]');
    return {
      fill: outline?.getAttribute('fill'),
      opacity: outline?.getAttribute('opacity'),
    };
  }, source);
  expect(exportedOutline).toEqual({ fill: 'none', opacity: '0.6' });
  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await expect(shape).toHaveAttribute('fill', 'none');
});

test('device libraries keep color and outline variants through editing and export', async ({
  page,
}) => {
  test.slow();
  const messages = messagesFor('en');
  const devices = [
    {
      kind: 'isometric-server',
      category: 'isometric-devices',
      isometric: true,
    },
    { kind: 'isometric-rack', category: 'isometric-devices', isometric: true },
    {
      kind: 'isometric-switch',
      category: 'isometric-devices',
      isometric: true,
    },
    { kind: 'tabler-network', category: 'tabler-devices', isometric: false },
  ];
  const paintedPaths = (element: Locator) =>
    element.locator('[data-shape-paint] path[fill]').evaluateAll((paths) =>
      paths.map((path) => ({
        d: path.getAttribute('d'),
        fill: path.getAttribute('fill'),
      })),
    );
  const filledColors = async (element: Locator) => [
    ...new Set(
      (await paintedPaths(element))
        .map(({ fill }) => fill)
        .filter((fill) => fill !== 'none'),
    ),
  ];
  await page.setViewportSize({ width: 1440, height: 900 });
  await openProject(
    page,
    messages,
    createProject('Isometric devices', id, now),
  );
  const canvas = page.locator('.interactive-canvas');
  const nodes = canvas.locator('[data-node-id]');
  const catalog = page.getByRole('dialog', {
    name: messages['palette.fullCatalogTitle'],
    exact: true,
  });
  const ids: string[] = [];
  for (const [index, { kind, category, isometric }] of devices.entries()) {
    await activateOfficeMenu(
      page,
      messages['office.menu.insert'],
      messages['office.menu.insertShapes'],
    );
    await catalog
      .getByRole('combobox', {
        name: messages['palette.fullCatalogLibrary'],
        exact: true,
      })
      .selectOption(category);
    const option = catalog.getByRole('button', {
      name: messages[`shape.${kind}`],
      exact: true,
    });
    await expect(option).toBeVisible();
    if (isometric)
      expect((await filledColors(option)).length).toBeGreaterThanOrEqual(3);
    await option.click();
    await expect(catalog).toHaveCount(0);
    const bounds = (await canvas.boundingBox())!;
    await canvas.click({
      position: {
        x: (bounds.width * (index + 1)) / (devices.length + 1),
        y: bounds.height / 2,
      },
    });
    await expect(nodes).toHaveCount(index + 1);
    const inserted = nodes.last();
    await expect(inserted.locator(':scope > path.scene-node')).toBeVisible();
    if (isometric)
      expect((await filledColors(inserted)).length).toBeGreaterThanOrEqual(3);
    ids.push((await inserted.getAttribute('data-node-id'))!);
  }

  const [server, rack, networkSwitch, tabler] = ids.map((nodeId) =>
    canvas.locator(`[data-node-id="${nodeId}"]`),
  );
  if (!(await page.locator('.objects-panel').isVisible()))
    await page
      .getByRole('button', { name: messages['format.objects'], exact: true })
      .click();
  await page
    .getByLabel(messages['diagram.target'], { exact: true })
    .selectOption(ids[0]);
  const properties = page.getByRole('region', {
    name: messages['diagram.properties'],
    exact: true,
  });
  await properties
    .getByRole('tab', { name: messages['office.property.format'], exact: true })
    .click();
  const fill = '#547d69';
  await properties
    .getByLabel(messages['diagram.fill'], { exact: true })
    .fill(fill);
  await expect.poll(() => filledColors(server)).toContain(fill);
  await properties
    .getByRole('button', {
      name: messages['transform.flipHorizontal'],
      exact: true,
    })
    .click();
  await expect(server.locator(':scope > path.scene-node')).toHaveAttribute(
    'transform',
    /scale\(-1 1\)/,
  );
  await expect(server.locator('[data-shape-paint]')).toHaveAttribute(
    'transform',
    /scale\(-1 1\)/,
  );
  const mode = properties.getByRole('combobox', {
    name: messages['diagram.deviceStyle'],
    exact: true,
  });
  await expect(mode).toHaveValue('color');
  await mode.selectOption('outline');
  await expect.poll(() => filledColors(server)).toEqual([]);
  await expect(
    server
      .locator(
        '[data-shape-paint] path[fill="none"][stroke]:not([stroke="none"])',
      )
      .first(),
  ).toBeVisible();
  await mode.selectOption('color');
  await expect.poll(() => filledColors(server)).toContain(fill);
  await expect(nodes).toHaveCount(devices.length);
  await mode.selectOption('outline');
  await expect.poll(() => filledColors(server)).toEqual([]);

  const facets = [
    ...(await paintedPaths(server)),
    ...(await paintedPaths(rack)),
    ...(await paintedPaths(networkSwitch)),
  ];
  const tablerIconPath = await tabler
    .locator(':scope > path.scene-node')
    .getAttribute('d');

  const dialog = await openImageDialog(page, messages);
  const source = (await exportImage(page, dialog, messages, 'svg')).toString(
    'utf8',
  );
  const exportedPaths = await page.evaluate((source) => {
    const image = new DOMParser().parseFromString(source, 'image/svg+xml');
    return [...image.querySelectorAll('path[fill]')].map((path) => ({
      d: path.getAttribute('d'),
      fill: path.getAttribute('fill'),
    }));
  }, source);
  expect(exportedPaths).toEqual(expect.arrayContaining(facets));
  expect(exportedPaths).toContainEqual(
    expect.objectContaining({ d: tablerIconPath }),
  );

  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
  const [archive] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: messages['export.download'], exact: true })
      .click(),
  ]);
  const reopened = await importProject(
    new Uint8Array(readFileSync((await archive.path())!)),
  );
  const saved = reopened.documents[0].pages[0].nodes;
  expect(saved.map(({ kind }) => kind)).toEqual(
    devices.map(({ kind }) => kind),
  );
  expect(saved[0].geometry.flipX).toBe(true);
  expect(resolveAppearance(saved[0]).fill).toBe(fill);
  expect(resolveAppearance(saved[0]).deviceStyle).toBe('outline');
});

test('symbol labels can be moved outside, edited, saved and exported upright', async ({
  page,
}) => {
  test.slow();
  const messages = messagesFor('en');
  const label = 'Uplink A2';
  const title = 'Symbol label placement';
  const nodeId = id();
  const project = createProject(title, id, now);
  const [workbook] = project.documents;
  const [model] = workbook.pages;
  const commands: EditCommand[] = [
    {
      type: 'insert',
      kind: 'isometric-server',
      id: nodeId,
      layerId: model.layers[0].id,
      position: { x: -90, y: -70 },
      geometry: { x: -90, y: -70, width: 180, height: 140, rotation: 37 },
    },
    {
      type: 'richText',
      id: nodeId,
      value: {
        version: 1,
        paragraphs: [
          {
            align: 'center',
            runs: [{ text: label, style: { fontSize: 32, fontWeight: 700 } }],
          },
          {
            align: 'center',
            runs: [{ text: 'Server room', style: { fontStyle: 'italic' } }],
          },
        ],
      },
    },
  ];
  const fixture = commands.reduce(
    (current, command) =>
      applyEdit(current, workbook.id, model.id, command, now),
    project,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await openProject(page, messages, fixture);
  const node = page.locator(`.interactive-canvas [data-node-id="${nodeId}"]`);
  const shape = node.locator(':scope > .scene-node');
  const external = node.locator('[data-external-label]');
  const externalBody = external.locator('[data-text-region="body"]');
  const run = externalBody.getByText(label, { exact: true });

  if (!(await page.locator('.objects-panel').isVisible()))
    await page
      .getByRole('button', { name: messages['format.objects'], exact: true })
      .click();
  await page
    .getByLabel(messages['diagram.target'], { exact: true })
    .selectOption(nodeId);
  const properties = page.getByRole('region', {
    name: messages['diagram.properties'],
    exact: true,
  });
  await properties
    .getByRole('tab', { name: messages['office.property.text'], exact: true })
    .click();
  const position = properties.getByRole('combobox', {
    name: messages['text.labelPosition'],
    exact: true,
  });
  await expect(position).toHaveValue('center');
  await expect(node.locator('[data-text-region="body"]')).toContainText(label);
  await expect(external).toHaveCount(0);

  await position.selectOption('above');
  await expect(run).toHaveCSS('font-size', '32px');
  await expect
    .poll(async () => {
      const body = await shape.boundingBox();
      const box = await externalBody.boundingBox();
      return !!body && !!box && box.y + box.height < body.y;
    })
    .toBe(true);

  await properties
    .getByRole('tab', { name: messages['office.property.format'], exact: true })
    .click();
  await properties
    .getByRole('button', {
      name: messages['transform.rotateRight'],
      exact: true,
    })
    .click();
  await properties
    .getByRole('button', {
      name: messages['transform.flipHorizontal'],
      exact: true,
    })
    .click();
  await expect(node).toHaveAttribute('transform', /rotate\(127 /);
  await expect(shape).toHaveAttribute('transform', /scale\(-1 1\)/);
  await properties
    .getByRole('tab', { name: messages['office.property.text'], exact: true })
    .click();
  await position.selectOption('below');
  const labelIsBelow = async () => {
    const body = await shape.boundingBox();
    const box = await externalBody.boundingBox();
    return !!body && !!box && box.y > body.y + body.height;
  };
  await expect.poll(labelIsBelow).toBe(true);
  const matrix = await externalBody.evaluate((element) => {
    const transform = (element as SVGGraphicsElement).getScreenCTM()!;
    return { a: transform.a, b: transform.b, c: transform.c, d: transform.d };
  });
  expect(matrix.a).toBeGreaterThan(0);
  expect(matrix.d).toBeGreaterThan(0);
  expect(matrix.b).toBeCloseTo(0);
  expect(matrix.c).toBeCloseTo(0);

  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .click();
  await expect(external).toHaveAttribute('data-external-label', 'above');
  await page
    .getByRole('button', { name: messages['editing.redo'], exact: true })
    .click();
  await expect(external).toHaveAttribute('data-external-label', 'below');

  await hideProperties(page);
  await run.dblclick();
  const textDialog = page.getByRole('dialog', {
    name: messages['rich.inlineTitle'],
    exact: true,
  });
  await expect(
    textDialog.getByRole('textbox', {
      name: messages['diagram.label'],
      exact: true,
    }),
  ).toContainText(label);
  const inlinePosition = textDialog.getByRole('combobox', {
    name: messages['text.labelPosition'],
    exact: true,
  });
  await expect(inlinePosition).toHaveValue('below');
  await inlinePosition.selectOption('center');
  await expect(external).toHaveCount(0);
  await inlinePosition.selectOption('above');
  await expect(external).toHaveAttribute('data-external-label', 'above');
  await expect(run).toHaveCSS('font-size', '32px');
  await textDialog
    .getByRole('button', { name: messages['office.close'], exact: true })
    .click();
  await page.locator('.interactive-canvas').press('Enter');
  await properties
    .getByRole('tab', { name: messages['office.property.text'], exact: true })
    .click();
  await expect(position).toHaveValue('above');
  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .click();
  await expect(external).toHaveCount(0);
  await expect(node.locator('[data-text-region="body"]')).toContainText(label);
  await page
    .getByRole('button', { name: messages['editing.undo'], exact: true })
    .click();
  await expect(external).toHaveAttribute('data-external-label', 'below');
  await expect.poll(labelIsBelow).toBe(true);

  const dialog = await openImageDialog(page, messages);
  const source = (await exportImage(page, dialog, messages, 'svg')).toString(
    'utf8',
  );
  const frame = await page.evaluate(
    ({ source, label }) => {
      const svg = document.importNode(
        new DOMParser().parseFromString(source, 'image/svg+xml')
          .documentElement,
        true,
      );
      Object.assign(svg.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        visibility: 'hidden',
      });
      document.body.append(svg);
      try {
        const bounds = svg.getBoundingClientRect();
        const text = [...svg.querySelectorAll('text')].find(
          (element) => element.textContent === label,
        )!;
        const lastLine = [...svg.querySelectorAll('text')].find(
          (element) => element.textContent === 'Server room',
        )!;
        const path = svg.querySelector('path[stroke-width="2"]')!;
        return {
          framed:
            text.getBoundingClientRect().top > bounds.top &&
            lastLine.getBoundingClientRect().bottom < bounds.bottom,
          below:
            text.getBoundingClientRect().top >
            path.getBoundingClientRect().bottom,
          weight: text.getAttribute('font-weight'),
        };
      } finally {
        svg.remove();
      }
    },
    { source, label },
  );
  expect(frame).toEqual({ framed: true, below: true, weight: '700' });

  await expect(page.locator('.save-status')).toHaveText(
    messages['project.saved'],
  );
  await page.reload();
  await page
    .getByRole('button', { name: messages['project.open'], exact: true })
    .click();
  await expect(run).toHaveCSS('font-size', '32px');
  await expect.poll(labelIsBelow).toBe(true);
});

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
      .getByRole('button', { name: messages['export.download'], exact: true })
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

async function sampleRaster(
  page: Page,
  bytes: Buffer,
  mimeType: 'image/png' | 'image/jpeg',
) {
  return page.evaluate(
    async (url) => {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () =>
          reject(new Error('Downloaded image could not be decoded'));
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
      const pixels = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      ).data;
      return {
        width: canvas.width,
        height: canvas.height,
        hasDarkInk: pixels.some(
          (red, i) =>
            i % 4 === 0 &&
            red < 100 &&
            pixels[i + 1] < 100 &&
            pixels[i + 2] < 100 &&
            pixels[i + 3] === 255,
        ),
        corner: pixel(0, 0),
        center: pixel(
          Math.floor(canvas.width / 2),
          Math.floor(canvas.height / 2),
        ),
      };
    },
    `data:${mimeType};base64,${bytes.toString('base64')}`,
  );
}

async function samplePng(page: Page, bytes: Buffer) {
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const samples = await sampleRaster(page, bytes, 'image/png');
  expect(samples.width).toBe(bytes.readUInt32BE(16));
  expect(samples.height).toBe(bytes.readUInt32BE(20));
  return samples;
}

function rasterFixture(title: string) {
  let project = createProject(title, id, now);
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
  return applyEdit(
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
  await openProject(page, messages, rasterFixture('PNG-Prüfung'));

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

async function sampleJpeg(page: Page, bytes: Buffer) {
  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  expect([...bytes.subarray(-2)]).toEqual([0xff, 0xd9]);
  return sampleRaster(page, bytes, 'image/jpeg');
}

function expectJpegPixel(pixel: number[], expected: [number, number, number]) {
  // JPEG compression can change RGB channels slightly, even in a solid area.
  for (const [index, channel] of expected.entries())
    expect(Math.abs(pixel[index] - channel)).toBeLessThanOrEqual(5);
  expect(pixel[3]).toBe(255);
}

test('JPEG downloads an opaque image with the selected background and resolution', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ theme: 'dark' }),
    ),
  );
  await openProject(page, messages, rasterFixture('JPEG review'));

  const chooseJpeg = async () => {
    const dialog = await openImageDialog(page, messages);
    const format = dialog.getByRole('combobox', {
      name: messages['diagramExport.format'],
      exact: true,
    });
    const background = dialog.getByRole('combobox', {
      name: messages['diagramExport.background'],
      exact: true,
    });
    await format.selectOption({ label: 'JPEG image (.jpg)' });
    await expect(background.getByRole('option')).toHaveText([
      'Page background',
      'White',
    ]);
    return { dialog, format, background };
  };

  const original = await chooseJpeg();
  await expect(original.background).toHaveValue('page');
  const one = await sampleJpeg(
    page,
    await exportImage(page, original.dialog, messages, 'jpg'),
  );
  expectJpegPixel(one.corner, [11, 14, 26]);
  expectJpegPixel(one.center, [18, 105, 211]);

  const enlarged = await chooseJpeg();
  await enlarged.background.selectOption('white');
  await enlarged.format.selectOption('png');
  await expect(enlarged.background).toHaveValue('transparent');
  await enlarged.format.selectOption('jpeg');
  await expect(enlarged.background).toHaveValue('white');
  await enlarged.dialog
    .getByRole('combobox', {
      name: messages['diagramExport.scale'],
      exact: true,
    })
    .selectOption('3');
  const dimensions = messages['diagramExport.dimensions']
    .replace('{width}', (one.width * 3).toLocaleString('en'))
    .replace('{height}', (one.height * 3).toLocaleString('en'));
  await expect(
    enlarged.dialog.getByText(dimensions, { exact: true }),
  ).toBeVisible();
  const three = await sampleJpeg(
    page,
    await exportImage(page, enlarged.dialog, messages, 'jpg'),
  );
  expect({ width: three.width, height: three.height }).toEqual({
    width: one.width * 3,
    height: one.height * 3,
  });
  expectJpegPixel(three.corner, [255, 255, 255]);
  expectJpegPixel(three.center, [18, 105, 211]);
});

test('JPEG on white uses readable automatic text and surface colors from the dark theme', async ({
  page,
}) => {
  const messages = messagesFor('en');
  await page.addInitScript(() =>
    localStorage.setItem(
      'koxora.preferences.v1',
      JSON.stringify({ theme: 'dark' }),
    ),
  );
  let project = createProject('JPEG contrast review', id, now);
  const document = project.documents[0];
  const model = document.pages[0];
  const layerId = model.layers[0].id;
  const tableId = id();
  const commands: EditCommand[] = [
    {
      type: 'insert',
      id: id(),
      kind: 'text',
      layerId,
      position: { x: 0, y: 0 },
      text: 'Readable text',
    },
    {
      type: 'insert',
      id: tableId,
      kind: 'table',
      layerId,
      position: { x: 0, y: 120 },
      geometry: { x: 0, y: 120, width: 210, height: 180, rotation: 0 },
    },
    { type: 'format', ids: [tableId], patch: { fill: 'none', stroke: 'none' } },
  ];
  for (const command of commands)
    project = applyEdit(project, document.id, model.id, command, now);
  await openProject(page, messages, project);
  const dialog = await openImageDialog(page, messages);
  await dialog
    .getByRole('combobox', { name: messages['diagramExport.format'] })
    .selectOption('jpeg');
  await dialog
    .getByRole('combobox', { name: messages['diagramExport.background'] })
    .selectOption('white');
  const image = await sampleJpeg(
    page,
    await exportImage(page, dialog, messages, 'jpg'),
  );
  expectJpegPixel(image.corner, [255, 255, 255]);
  expectJpegPixel(image.center, [239, 240, 248]);
  expect(image.hasDarkInk).toBe(true);
});

test('interface palette preview and application preserve drawing colors and exported SVG bytes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const messages = messagesFor('en');
  const fixture = svgFixture();
  await openProject(page, messages, fixture.project);
  await page.getByRole('tab', { name: imagePageTitle, exact: true }).click();
  const exportPage = async () =>
    exportImage(page, await openImageDialog(page, messages), messages, 'svg');
  const drawing = () =>
    page.locator('.interactive-canvas').evaluate((canvas) => {
      const css = getComputedStyle(canvas);
      return [
        css.getPropertyValue('--ink'),
        css.getPropertyValue('--surface'),
        css.getPropertyValue('--surface-muted'),
        ...Array.from(
          canvas.querySelectorAll('[data-node-id] text'),
          (text) => getComputedStyle(text).fill,
        ),
      ];
    });
  const original = await exportPage();
  const colors = await drawing();
  await page
    .getByRole('button', { name: messages['office.settings'], exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', {
      name: messages['office.settings.appearance'],
      exact: true,
    })
    .click();
  await dialog
    .getByRole('radio', { name: messages['palette.contrast'] })
    .check();
  await expect(page.locator('body')).toHaveAttribute(
    'data-palette',
    'contrast',
  );
  expect(await drawing()).toEqual(colors);
  await dialog.getByRole('button', { name: messages['palette.apply'] }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await drawing()).toEqual(colors);
  expect((await exportPage()).equals(original)).toBe(true);
});

test('mixed-size paragraphs retain their line boxes inside, above and below crowded shapes', async ({
  page,
}) => {
  const messages = messagesFor('en');
  let project = createProject('Text layout', id, now);
  const doc = project.documents[0],
    sheet = doc.pages[0];
  const positions = ['center', 'above', 'below'] as const;
  const ids = positions.map(() => id());
  for (const [index, labelPosition] of positions.entries()) {
    const geometry = {
      x: index * 250 - 350,
      y: -49,
      width: 200,
      height: 98,
      rotation: 0,
    };
    const node = ids[index];
    const commands: EditCommand[] = [
      {
        type: 'insert',
        id: node,
        kind: 'rectangle',
        geometry,
        position: geometry,
        layerId: sheet.layers[0].id,
      },
      { type: 'format', ids: [node], patch: { labelPosition } },
      {
        type: 'richText',
        id: node,
        value: {
          version: 1,
          paragraphs: [
            {
              align: 'center',
              runs: [{ text: 'Header', style: { fontSize: 42 } }],
            },
            {
              align: 'center',
              runs: [{ text: 'Subtitle', style: { fontSize: 18 } }],
            },
            {
              align: 'left',
              runs: [
                {
                  text: 'A long line that must wrap to the next line. '.repeat(
                    24,
                  ),
                  style: { fontSize: 24 },
                },
              ],
            },
            {
              align: 'right',
              runs: [{ text: 'Last', style: { fontSize: 32 } }],
            },
          ],
        },
      },
    ];
    for (const command of commands)
      project = applyEdit(project, doc.id, sheet.id, command, now);
  }
  await page.setViewportSize({ width: 1640, height: 1000 });
  await openProject(page, messages, project);
  async function checkLayout() {
    for (const node of ids) {
      const label = page.locator(
        '[data-node-id="' + node + '"] .scene-rich-label',
      );
      await expect(label.locator('p')).toHaveCount(4);
      const bounds = await label.locator('p').evaluateAll((ps) =>
        ps.map((p) => {
          const text = p.querySelector('span')!.getBoundingClientRect();
          return [text.top, text.bottom];
        }),
      );
      for (let i = 1; i < bounds.length; i++)
        expect(bounds[i][0]).toBeGreaterThanOrEqual(bounds[i - 1][1] - 1);
    }
  }
  await checkLayout();
  const dialog = await openImageDialog(page, messages);
  const svg = (await exportImage(page, dialog, messages, 'svg')).toString(
    'utf8',
  );
  const gaps = await page.evaluate((source) => {
    const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
    const text = Array.from(xml.querySelectorAll('text'));
    return text
      .filter((el) => el.textContent === 'Header')
      .map((el) => {
        const next = text[text.indexOf(el) + 1];
        return Number(next.getAttribute('y')) - Number(el.getAttribute('y'));
      });
  }, svg);
  expect(gaps).toHaveLength(3);
  for (const gap of gaps) expect(gap).toBeGreaterThan(18);
  await page.reload();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await checkLayout();
});
