import { test, expect, type Page } from '@playwright/test';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { activateOfficeMenu } from '../browser/office-menu-path';
import { hideProperties } from '../browser/canvas-layout';
import { createProject, exportProject } from '../../packages/project/src/index';
import {
  applyEdit,
  applyWorkbook,
  selectPage,
  resolveAppearance,
  DEFAULT_CONNECTION,
  type EditCommand,
  type ShapeKind,
} from '../../packages/editor-core/src/index';
// Captures genuine screenshots of the current studio for the public website.
// Nothing is drawn or retouched: the studio renders the project below and the
// browser records what it shows.
//
// Every control is reached by the accessible name a reader is told about. The
// names are written out per language instead of being read from the studio's
// message catalog, so a renamed control breaks this run instead of silently
// leaving the website describing an interface nobody can find.
const directory =
  process.env.KOXORA_STUDIO_SCREENSHOT_DIR ?? 'out/studio-screenshots';
const origin = 'http://127.0.0.1:4173';
const desktop = { width: 1440, height: 980 };
const phone = { width: 390, height: 844 };
const now = '2026-12-17T09:00:00.000Z';
const sizes: Record<string, { width: number; height: number }> = {};
type Locale = 'en' | 'de';
/** The studio's own accessible names, in the language being captured. */
const names = {
  en: {
    import: 'Import .koxora',
    importMenu: 'Import',
    importDiagram: 'Diagram from text…',
    diagramFile: 'Local file',
    exportMenu: 'Export',
    exportHtml: 'HTML…',
    htmlStyle: 'HTML page style',
    dark: 'Dark',
    open: 'Open project',
    saved: 'Saved on this device',
    fit: 'Fit content',
    settings: 'Settings…',
    appearance: 'Appearance',
    close: 'Close',
    expand: 'Expand canvas',
    restore: 'Restore workspace',
    templates: 'Marketplace',
    projects: 'Local projects',
    objects: 'Objects',
    element: 'Diagram element',
    properties: 'Element properties',
    text: 'Text',
    links: 'Links',
    linkType: 'Link type',
    destination: 'Destination page',
    cells: 'Table cell contents',
    help: 'Help',
    shortcuts: 'Keyboard shortcuts',
    pageActions: 'Page actions: ',
    editText: 'Edit text on canvas',
    pen: 'Freehand pen',
    draw: 'Draw',
    hex: 'Hex color code',
    brushSize: 'Brush size',
    undo: 'Undo',
    insert: 'Insert',
    browse: 'Shapes and symbols…',
    library: 'Shapes and symbols',
    file: 'File',
    print: 'Print…',
    data: 'Data',
    projectData: 'Project data…',
    importFile: 'Dataset file',
    importDataset: 'Import dataset',
    chart: 'Chart…',
    preview: 'Chart preview',
  },
  de: {
    import: '.koxora importieren',
    importMenu: 'Importieren',
    importDiagram: 'Diagramm aus Text…',
    diagramFile: 'Lokale Datei',
    exportMenu: 'Exportieren',
    exportHtml: 'HTML…',
    htmlStyle: 'Stil der HTML-Seite',
    dark: 'Dunkel',
    open: 'Projekt öffnen',
    saved: 'Auf diesem Gerät gespeichert',
    fit: 'Inhalt einpassen',
    settings: 'Einstellungen …',
    appearance: 'Darstellung',
    close: 'Schließen',
    expand: 'Zeichenfläche erweitern',
    restore: 'Arbeitsbereich wiederherstellen',
    templates: 'Marketplace',
    projects: 'Lokale Projekte',
    objects: 'Objekte',
    element: 'Diagrammelement',
    properties: 'Elementeigenschaften',
    text: 'Text',
    links: 'Links',
    linkType: 'Linktyp',
    destination: 'Zielseite',
    cells: 'Tabelleninhalte',
    help: 'Hilfe',
    shortcuts: 'Tastenkürzel',
    pageActions: 'Seitenaktionen: ',
    editText: 'Text auf der Zeichenfläche bearbeiten',
    pen: 'Freihandstift',
    draw: 'Zeichnen',
    hex: 'Hex-Farbcode',
    brushSize: 'Pinselgröße',
    undo: 'Rückgängig',
    insert: 'Einfügen',
    browse: 'Formen und Symbole…',
    library: 'Formen und Symbole',
    file: 'Datei',
    print: 'Drucken…',
    data: 'Daten',
    projectData: 'Projektdaten…',
    importFile: 'Datensatzdatei',
    importDataset: 'Datensatz importieren',
    chart: 'Diagramm…',
    preview: 'Diagrammvorschau',
  },
} as const;
/**
 * The sample project, written in the language of the page that shows it. A
 * diagram is the reader's own content and the studio never translates it, so
 * each language gets its own project rather than one relabelled interface.
 */
const sample = {
  en: {
    project: 'Product discovery',
    document: 'Discovery',
    overview: 'Overview',
    notes: 'Research notes',
    second: 'Delivery',
    idea: 'New idea',
    research: ['Research ', 'options'],
    review: 'Review',
    revise: 'Revise draft',
    release: 'Release notes',
    archive: 'Archive',
    planTitle: 'Launch plan',
    planBody: 'Checklist\nSign-off',
    table: [
      ['Task', 'Owner', 'Status'],
      ['Interviews', 'Ada', 'Done'],
      ['Prototype', 'Lin', 'In progress'],
    ],
  },
  de: {
    project: 'Produktfindung',
    document: 'Erkundung',
    overview: 'Überblick',
    notes: 'Recherchenotizen',
    second: 'Umsetzung',
    idea: 'Neue Idee',
    research: ['Optionen ', 'recherchieren'],
    review: 'Prüfung',
    revise: 'Entwurf überarbeiten',
    release: 'Versionshinweise',
    archive: 'Archiv',
    planTitle: 'Startplan',
    planBody: 'Checkliste\nFreigabe',
    table: [
      ['Aufgabe', 'Zuständig', 'Status'],
      ['Interviews', 'Ada', 'Erledigt'],
      ['Prototyp', 'Lin', 'In Arbeit'],
    ],
  },
} as const;
type ShapeId =
  | 'idea'
  | 'research'
  | 'review'
  | 'revise'
  | 'release'
  | 'archive'
  | 'table'
  | 'plan';
const layout: {
  id: ShapeId;
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
}[] = [
  { id: 'idea', kind: 'ellipse', x: -400, y: -260, width: 180, height: 100 },
  {
    id: 'research',
    kind: 'rectangle',
    x: -130,
    y: -260,
    width: 240,
    height: 100,
  },
  { id: 'review', kind: 'diamond', x: 200, y: -275, width: 200, height: 130 },
  { id: 'archive', kind: 'database', x: -390, y: -70, width: 160, height: 120 },
  {
    id: 'revise',
    kind: 'rounded-rectangle',
    x: -130,
    y: -60,
    width: 240,
    height: 100,
  },
  { id: 'release', kind: 'document', x: 200, y: -60, width: 200, height: 100 },
  { id: 'table', kind: 'table', x: -400, y: 120, width: 510, height: 150 },
  { id: 'plan', kind: 'container', x: 200, y: 120, width: 200, height: 150 },
];
const edges: [ShapeId, ShapeId][] = [
  ['idea', 'research'],
  ['research', 'review'],
  ['review', 'release'],
  ['review', 'revise'],
  ['revise', 'research'],
  ['release', 'plan'],
  ['idea', 'archive'],
];
function build(locale: Locale) {
  const content = sample[locale];
  let project = createProject(content.project, () => crypto.randomUUID(), now);
  const document = project.documents[0];
  const first = document.pages[0];
  const layerId = first.layers[0].id;
  const edit = (command: EditCommand) => {
    project = applyEdit(project, document.id, first.id, command, now);
  };
  const labels: Partial<Record<ShapeId, string>> = {
    idea: content.idea,
    research: content.research.join(''),
    review: content.review,
    revise: content.revise,
    release: content.release,
    archive: content.archive,
    plan: content.planBody,
  };
  const ids = {} as Record<ShapeId, string>;
  for (const shape of layout) {
    ids[shape.id] = crypto.randomUUID();
    edit({
      type: 'insert',
      id: ids[shape.id],
      kind: shape.kind,
      text: labels[shape.id] ?? '',
      position: { x: shape.x, y: shape.y },
      geometry: {
        x: shape.x,
        y: shape.y,
        width: shape.width,
        height: shape.height,
        rotation: 0,
      },
      layerId,
    });
  }
  const node = (id: string) =>
    project.documents[0].pages[0].nodes.find((entry) => entry.id === id)!;
  // The sample uses the same editable fill and stroke properties as user projects.
  const palette: Record<ShapeId, [string, string]> = {
    idea: ['#c5b6ff', '#8256eb'],
    research: ['#e1ebff', '#7297f4'],
    review: ['#ffe6b7', '#da9734'],
    revise: ['#f9d5ea', '#d669a4'],
    archive: ['#d3e2fa', '#7297f4'],
    release: ['#c4f6ed', '#2ab4a5'],
    plan: ['#d1f6fc', '#38b3cd'],
    table: ['#eeeaff', '#9775e8'],
  };
  for (const { id } of layout) {
    const [fill, stroke] = palette[id];
    edit({
      type: 'updateNode',
      id: ids[id],
      text: labels[id] ?? '',
      style: { ...resolveAppearance(node(ids[id])), fill, stroke },
    });
  }
  // The table and the container carry their text in regions of their own:
  // cells that are edited one at a time, and a title beside the body.
  for (const [id, textRegions] of [
    [
      ids.table,
      {
        version: 1,
        type: 'table',
        headerRow: true,
        cells: content.table.map((row) => [...row]),
      },
    ],
    [ids.plan, { version: 1, type: 'container', title: content.planTitle }],
  ] as const)
    edit({
      type: 'updateNode',
      id,
      text: String(node(id).content.text ?? ''),
      style: resolveAppearance(node(id)),
      textRegions,
    });
  for (const [source, target] of edges)
    edit({
      type: 'connect',
      id: crypto.randomUUID(),
      sourceId: ids[source],
      targetId: ids[target],
      layerId,
      options: { ...DEFAULT_CONNECTION },
    });
  // Two words formatted differently, which is what word-level formatting is.
  edit({
    type: 'richText',
    id: ids.research,
    value: {
      version: 1,
      paragraphs: [
        {
          align: 'center',
          runs: [
            {
              text: content.research[0],
              style: { fontWeight: 700, textColor: '#2766d7' },
            },
            { text: content.research[1], style: { fontStyle: 'italic' } },
          ],
        },
      ],
    },
  });
  for (const command of [
    {
      type: 'renameDocument',
      documentId: document.id,
      title: content.document,
    },
    { type: 'renamePage', pageId: first.id, title: content.overview },
    { type: 'newPage', documentId: document.id, title: content.notes },
    { type: 'newDocument', title: content.second },
  ] as const)
    project = applyWorkbook(project, command, () => crypto.randomUUID(), now);
  project = selectPage(project, document.id, first.id);
  return { project, ids };
}
async function settle(page: Page) {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
}
async function shoot(page: Page, name: string) {
  mkdirSync(directory, { recursive: true });
  const buffer = await page.screenshot({ path: `${directory}/${name}.png` });
  const size = await page.evaluate(
    (data) =>
      new Promise<{ width: number; height: number; webp: string }>(
        (resolve, reject) => {
          const image = new Image();
          image.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            canvas.getContext('2d')!.drawImage(image, 0, 0);
            resolve({
              width: image.naturalWidth,
              height: image.naturalHeight,
              webp: canvas.toDataURL('image/webp', 0.9),
            });
          };
          image.onerror = () =>
            reject(new Error('Screenshot could not be decoded'));
          image.src = `data:image/png;base64,${data}`;
        },
      ),
    buffer.toString('base64'),
  );
  writeFileSync(
    `${directory}/${name}.webp`,
    Buffer.from(size.webp.split(',')[1]!, 'base64'),
  );
  sizes[name] = { width: size.width, height: size.height };
}
/**
 * Use Settings → Appearance. Initial language comes from the context.
 */
async function preference(
  page: Page,
  open: string,
  field: string,
  value: string,
  close: string,
) {
  await page.getByRole('button', { name: open, exact: true }).click();
  await page
    .getByRole('button', {
      name: field === 'Darstellung' ? 'Erscheinungsbild' : 'Appearance',
      exact: true,
    })
    .click();
  await page
    .getByRole('dialog', { name: open, exact: true })
    .getByRole('combobox', { name: field, exact: true })
    .selectOption(value);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: close, exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function capture(page: Page, locale: Locale) {
  const ui = names[locale];
  // Retain original public English image URLs.
  const localized = (name: string) => (locale === 'en' ? name : name + '-de');
  const content = sample[locale];
  // A control that is not there fails here, by name, instead of at the end.
  page.setDefaultTimeout(15000);
  await page.setViewportSize(desktop);
  await page.clock.setFixedTime(new Date(now));
  // The library first, before anything is imported: once a project exists on
  // the device the studio lists it, which is the point of local-first and
  // also why a first-time view has to be captured first.
  await page.goto(`${origin}/`);
  await expect(
    page.getByRole('button', { name: ui.import, exact: true }),
  ).toBeVisible();
  await settle(page);
  await shoot(page, localized('docs-dashboard'));
  const appearance = (theme: 'dark' | 'light') =>
    preference(page, ui.settings, ui.appearance, theme, ui.close);
  await appearance('dark');
  // The Marketplace gets a pinned first-party test feed for offline capture.
  const source = process.env.KOXORA_MARKETPLACE_ASSETS;
  await page.route('https://koxora.app/marketplace/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    if (!/^[a-zA-Z0-9._-]+$/.test(file) || file.includes('..'))
      return route.abort();
    return route.fulfill({
      body: readFileSync(
        join(
          source ?? 'tests/assets/marketplace',
          !source && file === 'studio-0.4.json' ? 'catalog.json' : file,
        ),
      ),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page
    .locator('.start-actions')
    .getByRole('button', { name: ui.templates, exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: ui.templates, exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('.market-art img').first()).toBeVisible();
  await expect
    .poll(() =>
      page.locator('.market-art').evaluateAll(async (tiles) => {
        const visible = tiles.filter((tile) => {
          const bounds = tile.getBoundingClientRect();
          return bounds.bottom > 0 && bounds.top < window.innerHeight;
        });
        return (
          visible.length > 0 &&
          (
            await Promise.all(
              visible.map(async (tile) => {
                const image = tile.querySelector('img');
                if (!image) return false;
                await image.decode();
                return image.naturalWidth > 0;
              }),
            )
          ).every(Boolean)
        );
      }),
    )
    .toBe(true);
  await settle(page);
  await shoot(page, `docs-templates-${locale}`);
  // The navigation button also announces the number of local projects.
  await page
    .getByRole('button', { name: new RegExp(`^${ui.projects}\\s*\\d+$`) })
    .click();
  const archive = createProject(
    content.archive,
    () => crypto.randomUUID(),
    now,
  );
  const reference = archive.documents[0];
  reference.title = locale === 'de' ? 'Entwürfe' : 'Drafts';
  reference.pages[0].title = locale === 'de' ? 'Skizzen' : 'Sketches';
  await page.getByRole('button', { name: ui.import, exact: true }).click();
  await page
    .getByRole('dialog')
    .getByLabel(ui.import, { exact: true })
    .setInputFiles({
      name: 'archive.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(archive)),
    });
  await expect(page.locator('.save-status')).toHaveText(ui.saved);
  const { project, ids } = build(locale);
  await page.getByRole('button', { name: ui.import, exact: true }).click();
  await page
    .getByRole('dialog')
    .getByLabel(ui.import, { exact: true })
    .setInputFiles({
      name: 'sample.koxora',
      mimeType: 'application/zip',
      buffer: Buffer.from(await exportProject(project)),
    });
  await expect(page.locator('[data-node-id]').first()).toBeVisible({
    timeout: 30_000,
  });
  const fit = async () => {
    await page.getByRole('button', { name: ui.fit, exact: true }).click();
    // Wait for the automatic local save so the status shows a settled state.
    await expect(page.locator('.save-status')).toHaveText(ui.saved);
    await settle(page);
  };
  /** Selects through the object list, because a click on a label edits it. */
  const select = async (id: string) => {
    if (!(await page.getByLabel(ui.element, { exact: true }).isVisible()))
      await page.getByRole('button', { name: ui.objects, exact: true }).click();
    await page.getByLabel(ui.element, { exact: true }).selectOption(id);
    const region = page.getByRole('region', {
      name: ui.properties,
      exact: true,
    });
    await expect(region).toBeVisible();
    return region;
  };
  await fit();
  // Only what is in view is drawn, so the count is taken once it all fits.
  await expect(page.locator('[data-node-id]')).toHaveCount(layout.length);
  await shoot(page, localized('editor-dark'));
  await appearance('light');
  await fit();
  await shoot(page, localized('editor-light'));
  await appearance('dark');
  // Each language gets its own narrow-screen screenshot, so a reader never
  // sees the interface in a language the page is not written in. The studio
  // arranges its panels for the window it starts in, so the phone view is
  // loaded at that size rather than squeezed from a desktop one.
  const reopen = async (viewport: { width: number; height: number }) => {
    await page.setViewportSize(viewport);
    await page.reload();
    await page
      .locator('.project-card')
      .filter({ hasText: content.project })
      .getByRole('button', { name: ui.open, exact: true })
      .click();
    await expect(page.locator('[data-node-id]').first()).toBeVisible();
    await fit();
  };
  await reopen(phone);
  await shoot(page, `editor-small-${locale}`);
  await reopen(desktop);
  /** A settled picture: the save has landed and nothing is half-focused. */
  const snap = async (name: string, blur = true) => {
    await expect(page.locator('.save-status')).toHaveText(ui.saved);
    if (blur) await settle(page);
    await shoot(page, name);
  };
  // The documentation pages show what a reader is told about, each reached
  // the way the documentation says to reach it.
  let properties = await select(ids.review);
  await fit();
  await snap(localized('docs-properties'));
  const tabs = page.locator('.inspector-tabs [role=tab]');
  await tabs.nth(1).click();
  await expect(
    page.getByRole('textbox', {
      name: locale === 'de' ? 'Seitencode' : 'Page code',
      exact: true,
    }),
  ).toHaveValue(new RegExp(content.review));
  await expect(page.locator('.canvas-stage')).not.toHaveAttribute('inert', '');
  // The code tab can be wider than Properties. Keep the edge devices in view.
  await fit();
  await snap(`docs-live-${locale}`);
  await tabs.first().click();
  await expect(properties).toBeVisible();
  // A link is authored in the Links tab and applies as it is chosen.
  await properties.getByRole('tab', { name: ui.links, exact: true }).click();
  await properties
    .getByLabel(ui.linkType, { exact: true })
    .selectOption('page');
  await properties
    .getByLabel(ui.destination, { exact: true })
    .selectOption({ label: content.notes });
  await snap(`docs-links-${locale}`);
  await page.getByRole('button', { name: ui.undo, exact: true }).click();
  // A table keeps one text per cell; its Text tab shows the grid.
  properties = await select(ids.table);
  await properties.getByRole('tab', { name: ui.text, exact: true }).click();
  await expect(
    properties.getByRole('region', { name: ui.cells, exact: true }),
  ).toBeVisible();
  await snap(`docs-table-${locale}`);
  // Back to nothing selected and the object list closed, which is how the
  // workbench looks before a reader has touched anything. A click on blank
  // canvas clears the selection; fitted content always leaves a margin.
  await page.getByRole('button', { name: ui.objects, exact: true }).click();
  await expect(page.getByLabel(ui.element, { exact: true })).toHaveCount(0);
  const blank = (await page.locator('.interactive-canvas').boundingBox())!;
  await page.mouse.click(blank.x + 14, blank.y + 14);
  await expect(
    page.getByRole('region', { name: ui.properties, exact: true }),
  ).toHaveCount(0);
  // Expand a second project without leaving the current page.
  const second = page.locator(
    '[data-tree-id="' + archive.manifest.projectId + '"]',
  );
  await second.press('ArrowRight');
  const folder = page.locator(
    '[data-tree-id="' + archive.manifest.projectId + ':' + reference.id + '"]',
  );
  await folder.press('ArrowRight');
  await expect(
    page.locator(
      '[data-tree-id="' +
        archive.manifest.projectId +
        ':' +
        reference.pages[0].id +
        '"]',
    ),
  ).toBeVisible();
  await snap(`docs-navigator-${locale}`);
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: ui.help, exact: true })
    .click();
  await page.getByRole('menuitem', { name: ui.shortcuts, exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await snap(localized('docs-shortcuts'), false);
  await page.keyboard.press('Escape');
  // When Properties is hidden, double-clicking opens the floating text editor.
  await hideProperties(page);
  await page.locator(`[data-node-id="${ids.research}"]`).first().dblclick();
  const editor = page.getByRole('dialog', { name: ui.editText, exact: true });
  await expect(editor).toBeVisible();
  await expect(editor.locator('[contenteditable]')).toContainText(
    content.research.join(''),
  );
  await snap(`docs-rich-text-${locale}`, false);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: ui.draw, exact: true }).click();
  await page.getByRole('button', { name: ui.pen, exact: true }).click();
  await page
    .getByRole('textbox', { name: ui.hex, exact: true })
    .fill('#e9a83b');
  await page
    .getByRole('spinbutton', { name: ui.brushSize, exact: true })
    .fill('5');
  // The stroke goes through the free band between two rows of the diagram,
  // measured from where the studio actually drew them.
  const drawn = async (id: string) =>
    (await page.locator(`[data-node-id="${id}"]`).first().boundingBox())!;
  const above = await drawn(ids.revise);
  const below = await drawn(ids.table);
  const beside = await drawn(ids.plan);
  const top = above.y + above.height;
  const gap = below.y - top;
  const from = below.x + 16;
  const to = beside.x - 28;
  await page.mouse.move(from, top + gap / 2);
  await page.mouse.down();
  for (let i = 1; i <= 60; i++)
    await page.mouse.move(
      from + ((to - from) * i) / 60,
      top + gap / 2 + Math.sin(i / 5) * (gap / 2 - 16),
    );
  await page.mouse.up();
  await expect(page.locator('[data-node-id]')).toHaveCount(layout.length + 1);
  await snap(`docs-freehand-${locale}`);
  await page.getByRole('button', { name: ui.undo, exact: true }).click();
  await expect(page.locator('[data-node-id]')).toHaveCount(layout.length);
  await page.keyboard.press('Escape');
  // The element browser: every built-in element with its name.
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: ui.insert, exact: true })
    .press('Enter');
  await page
    .getByRole('menu', { name: ui.insert, exact: true })
    .getByRole('menuitem', { name: ui.browse, exact: true })
    .press('Enter');
  await expect(
    page.getByRole('dialog', { name: ui.library, exact: true }),
  ).toBeVisible();
  await snap(`docs-library-${locale}`);
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, ui.file, ui.print);
  const dialog = page.getByRole('dialog');
  const sheet = dialog.getByRole('img');
  await expect(sheet).toBeVisible();
  await sheet.evaluate((image: HTMLImageElement) => image.decode());
  await snap(`docs-print-${locale}`);
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, ui.file, ui.exportMenu, ui.exportHtml);
  await dialog
    .getByRole('combobox', { name: ui.htmlStyle, exact: true })
    .selectOption('lagoon');
  await dialog.getByRole('radio', { name: ui.dark, exact: true }).check();
  await dialog.getByRole('checkbox').last().check();
  await snap(`docs-html-${locale}`);
  await page.keyboard.press('Escape');

  // Use one small, reproducible dataset for both the import and chart guides.
  await activateOfficeMenu(page, ui.data, ui.projectData);
  const csv =
    locale === 'en'
      ? 'Month,Orders\nJan,24\nFeb,32\nMar,28\nApr,49\nMay,52\nJun,68'
      : 'Monat,Bestellungen\nJan,24\nFeb,32\nMärz,28\nApr,49\nMai,52\nJun,68';
  const name = locale === 'en' ? 'Orders.csv' : 'Bestellungen.csv';
  writeFileSync(join(directory, name), csv + '\n');
  await dialog.getByLabel(ui.importFile, { exact: true }).setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  const save = dialog.getByRole('button', {
    name: ui.importDataset,
    exact: true,
  });
  await expect(save).toBeEnabled();
  await expect(
    dialog.getByRole('cell', { name: '68', exact: true }),
  ).toBeVisible();
  await snap(`docs-data-${locale}`);
  await save.click();
  await dialog.getByRole('button', { name: ui.close, exact: true }).click();
  await activateOfficeMenu(page, ui.insert, ui.chart);
  await expect(
    dialog.getByRole('img', { name: ui.preview, exact: true }),
  ).toBeVisible();
  await dialog.locator('.chart-values summary').click();
  await expect(dialog.locator('.chart-values tbody tr')).toHaveCount(6);
  await snap(`docs-chart-${locale}`);
  await page.keyboard.press('Escape');
  await activateOfficeMenu(page, ui.file, ui.importMenu, ui.importDiagram);
  await dialog
    .getByLabel(ui.diagramFile, { exact: true })
    .setInputFiles('docs/examples/library.mmd');
  const graph = dialog.locator('svg.diagram-text-preview');
  await expect(graph.locator('[data-node-id]')).toHaveCount(4);
  await expect(graph.locator('[data-connection-id]')).toHaveCount(3);
  await expect(graph).toContainText('FK reader_id');
  await dialog.locator('.source-actions .primary').click();
  await expect(dialog).toHaveCount(0);
  await page.locator('.inspector-tabs [role=tab]').nth(1).click();
  // The imported page is now live in the regular canvas. The preview only
  // appears while Studio is reviewing an uncommitted source draft.
  await expect(
    page.getByRole('textbox', {
      name: locale === 'de' ? 'Diagrammtext' : 'Diagram source',
      exact: true,
    }),
  ).toHaveValue(/reader_id FK/);
  const canvas = page.locator('.interactive-canvas');
  await expect(canvas.locator('[data-node-id]')).toHaveCount(4);
  await expect(canvas.locator('[data-connection-id]')).toHaveCount(3);
  await expect(canvas).toContainText('FK reader_id');
  await fit();
  await snap(`docs-diagram-${locale}`);
}
test('capture studio screenshots for the website', async ({ browser }) => {
  test.setTimeout(240000);
  // One profile per language, so neither run sees the other's projects and
  // each starts the way a first visit does.
  for (const locale of ['en', 'de'] as const) {
    const context = await browser.newContext({
      viewport: desktop,
      locale: locale === 'de' ? 'de-DE' : 'en-US',
    });
    const page = await context.newPage();
    try {
      await capture(page, locale);
    } finally {
      await context.close();
    }
  }
  const entries = Object.entries(sizes)
    .map(
      ([name, size]) =>
        `  '${name}': { width: ${size.width}, height: ${size.height} },`,
    )
    .join('\n');
  writeFileSync(
    join(directory, 'screenshots.ts'),
    `// Generated by tests/assets/studio-screenshots.spec.ts. Do not edit.\n` +
      `export const screenshotSizes: Record<\n  string,\n  { width: number; height: number }\n> = {\n${entries}\n};\n`,
  );
});
