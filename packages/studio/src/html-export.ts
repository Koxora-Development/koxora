import {
  evaluateTable,
  isDrawing,
  pageLinks,
  sceneDisplayText,
  type Bounds,
  type Scene,
  type LinkTarget,
} from '@koxora/editor-core';
import { htmlViewerColors, type HtmlViewerStyle } from './html-viewer-colors';
import {
  htmlSelection,
  layerControls,
  chartFilters,
  viewerControls,
} from './html-viewer';
import { chartTable } from './chart-table';
import { locales, resolveLocale, translate } from '@koxora/i18n';
import {
  safeExternalUrl,
  type Document,
  type Page,
  type Project,
} from '@koxora/project';
import {
  createDiagramSvg,
  diagramExportFilename,
  DiagramExportError,
  planDiagramExport,
  serializeDiagramSvg,
} from './diagram-export';

export type HtmlExportOptions = {
  style?: HtmlViewerStyle;
  includeValues?: boolean;
  includeConnections?: boolean;
  includeLayers?: boolean;
  omittedLayers?: ReadonlySet<string>;
  includeExternal?: boolean;
};
export type HtmlExportScope = 'page' | 'document' | 'project';
export const maxHtmlExportPages = 32;
const maxHtmlExportBytes = 24 * 1024 * 1024;
const svgNamespace = 'http://www.w3.org/2000/svg';

const zoomOptions = [
  { value: 'fit', label: 'htmlExport.viewer.zoomFit' },
  { value: 'actual', label: 'htmlExport.viewer.zoomActual' },
  { value: 'double', label: 'htmlExport.viewer.zoomDouble' },
] as const;

const viewerCss = `
  :root { background: var(--viewer-background); color: var(--viewer-ink); font: 1rem/1.5 system-ui, sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0 auto; max-width: 76rem; padding: clamp(1rem, 3vw, 2.5rem); overflow-wrap: anywhere; }
  h1, h2 { line-height: 1.2; margin: .25rem 0 1rem; }
  a { color: var(--viewer-accent); }
  nav, section { background: var(--viewer-surface); border: 1px solid var(--viewer-line); border-radius: .75rem; padding: clamp(1rem, 3vw, 1.5rem); }
  nav ol { padding-inline-start: 1.75rem; margin-block: .5rem; }
  section { margin-block-start: 1.25rem; scroll-margin-block: 1rem; }
  section:target { border-color: var(--viewer-accent); }
  .chart-values { margin-block: .75rem; }
  .chart-values summary { cursor: pointer; color: var(--viewer-accent); }
  .chart-values div { max-height: 24rem; overflow: auto; }
  .chart-values table { border-collapse: collapse; inline-size: 100%; }
  .chart-values :is(th,td) { text-align: start; padding: .5rem; border: 1px solid var(--viewer-line); font-variant-numeric: tabular-nums; }
  .chart-values th { background: var(--viewer-background); }
  .document-title { color: var(--viewer-muted); margin: 0; }
  a:focus-visible, summary:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
  .diagram { --viewport-height: min(65vh, 44rem); margin-block-end: 1rem; }
  .diagram-zoom { display: flex; flex-wrap: wrap; gap: .25rem .75rem; min-inline-size: 0; padding: 0; margin: 0 0 .75rem; border: 0; }
  .diagram-zoom legend { padding: 0; font-weight: 600; }
  .diagram-zoom label { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.5rem; cursor: pointer; }
  .diagram-zoom input { margin: 0; accent-color: var(--viewer-accent); }
  .diagram-viewport { background: #fff; max-height: var(--viewport-height); overflow: auto; outline: 1px solid var(--viewer-line); border-radius: .5rem; }
  .diagram-viewport:focus-visible { outline: 2px solid var(--viewer-accent); }
  .diagram-canvas { display: block; width: min(100%, var(--diagram-width), calc(var(--viewport-height) * var(--diagram-ratio))); height: auto; max-width: none; margin-inline: auto; }
  .diagram:has(input[value="actual"]:checked) .diagram-canvas { width: var(--diagram-width); }
  .diagram:has(input[value="double"]:checked) .diagram-canvas { width: calc(2 * var(--diagram-width)); }
  .diagram-canvas text { -webkit-user-select: text; user-select: text; }
  .diagram-canvas a { cursor: pointer; }
  .diagram-canvas a:focus-visible { outline-color: #2353c4; }
  .diagram-target { scroll-margin: .5rem; }
  .diagram-target:target { outline: 2px solid #2353c4; outline-offset: 3px; }
  .connection-index { margin-block: 1rem; }
  .connection-index summary { cursor: pointer; color: var(--viewer-accent); font-weight: 600; }
  .connection-index label { display: flex; align-items: center; gap: .45rem; min-height: 2.75rem; }
  .connection-index input { accent-color: var(--viewer-accent); }
  .connection-index:has(input:checked) .unlabelled { display: none; }
  .connection-index div { max-height: 24rem; overflow: auto; margin-top: .5rem; }
  .connection-index table { table-layout: fixed; border-spacing: 0; width: 100%; }
  .connection-index :is(th,td) { text-align: start; padding: .5rem; border-bottom: 1px solid var(--viewer-line); }
  .connection-index th { position: sticky; top: 0; background: var(--viewer-background); }
  .connection-index a { display: block; padding-block: .25rem; scroll-margin-block: 5rem; }
  .connection-index a:focus-visible { outline: 2px solid currentColor; }
  .diagram-area, .diagram-track { fill: none; stroke: transparent; pointer-events: none; vector-effect: non-scaling-stroke; }
  .diagram-canvas a .diagram-area { fill: transparent; stroke: #2353c459; stroke-width: 1px; stroke-dasharray: 4 4; pointer-events: fill; }
  .diagram-canvas a .diagram-track { stroke-width: 14px; pointer-events: stroke; }
  .diagram-canvas a:is(:hover, :focus) .diagram-area, .diagram-target:target > .diagram-area { fill: #2353c421; stroke: #2353c4; stroke-width: 2px; }
  .diagram-canvas a:is(:hover, :focus) .diagram-track, .diagram-target:target > .diagram-track { stroke: #2353c450; stroke-width: 14px; }
`;

type DiagramElement = {
  group: SVGGElement;
  label: string;
  stroke: boolean;
  classes: string[];
  fragment?: string;
  target?: LinkTarget;
};
type ExportedPage = {
  title: string;
  elements: Map<string, DiagramElement>;
};

function pageFragment(pageId: string): string {
  return `page-${pageId}`;
}

function elementFragment(elementId: string): string {
  return `element-${elementId}`;
}

function linkDestination(
  target: LinkTarget,
  pages: Map<string, ExportedPage>,
): { href: string; title: string; external: boolean } | null {
  switch (target.type) {
    case 'url': {
      const href = safeExternalUrl(target.url);
      if (!href) return null;
      const url = new URL(href);
      return { href, title: url.host || url.pathname, external: true };
    }
    case 'page': {
      const page = pages.get(target.pageId);
      return page
        ? {
            href: `#${pageFragment(target.pageId)}`,
            title: page.title,
            external: false,
          }
        : null;
    }
    case 'element': {
      const element = pages.get(target.pageId)?.elements.get(target.elementId);
      return element?.fragment
        ? {
            href: `#${element.fragment}`,
            title: element.label,
            external: false,
          }
        : null;
    }
    case 'project':
      return null;
  }
}

function rebaseSvgReferences(svg: SVGSVGElement, prefix: string): void {
  const ids = new Map<string, string>();
  for (const [index, node] of [...svg.querySelectorAll('[id]')].entries()) {
    const id = `${prefix}-svg-${index + 1}`;
    if (!ids.has(node.id)) ids.set(node.id, id);
    node.id = id;
  }
  for (const node of svg.querySelectorAll('[clip-path]')) {
    const source = node.getAttribute('clip-path');
    const rebased = source && ids.get(source.slice(5, -1));
    if (!rebased) throw new DiagramExportError('encoding');
    node.setAttribute('clip-path', `url(#${rebased})`);
  }
  for (const attribute of ['aria-labelledby', 'aria-describedby']) {
    for (const node of svg.querySelectorAll(`[${attribute}]`)) {
      const source = node.getAttribute(attribute)?.trim().split(/\s+/u) ?? [];
      const values = source.map((id) => ids.get(id)).filter(Boolean);
      if (values.length) node.setAttribute(attribute, values.join(' '));
      else node.removeAttribute(attribute);
    }
  }
}

function diagramViewport(
  document: globalThis.Document,
  svg: SVGSVGElement,
  page: Page,
  bounds: Bounds,
  locale: string,
): HTMLElement {
  svg.classList.add('diagram-canvas');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', page.title);
  const host = document.createElement('div');
  host.className = 'diagram';
  host.style.setProperty('--diagram-width', `${bounds.width}px`);
  host.style.setProperty(
    '--diagram-ratio',
    String(bounds.width / bounds.height),
  );
  const zoom = document.createElement('fieldset');
  zoom.className = 'diagram-zoom';
  const legend = document.createElement('legend');
  legend.textContent = translate(locale, 'htmlExport.viewer.zoom');
  zoom.append(legend);
  for (const { value, label } of zoomOptions) {
    const option = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = `zoom-${page.id}`;
    input.value = value;
    input.defaultChecked = value === 'fit';
    option.append(input, translate(locale, label));
    zoom.append(option);
  }
  const viewport = document.createElement('div');
  viewport.className = 'diagram-viewport';
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute(
    'aria-label',
    translate(locale, 'htmlExport.viewer.viewport', { title: page.title }),
  );
  viewport.append(svg);
  host.append(zoom, viewport);
  return host;
}

// Never disclose formulas in accessible names or in the connection index.
function displayLabel(
  item: Scene['nodes'][number] | Scene['connections'][number],
) {
  const regions = 'textRegions' in item ? item.textRegions : undefined;
  const text =
    regions?.type === 'table'
      ? evaluateTable(regions)[0][0]
      : regions?.type === 'container' && regions.title.trim()
        ? regions.title
        : sceneDisplayText(item);
  return text.trim().replace(/\s+/gu, ' ').slice(0, 120);
}

// Record only visible, attached connections. Ordinary line drawings and
// loose ends must never imply a relationship between two shapes.
function connectionIndex(
  section: HTMLElement,
  page: Page,
  scene: Scene,
  groups: Map<string, SVGGElement>,
  locale: string,
  consume: (size: string) => void,
  classes: Map<string, string[]>,
) {
  const document = section.ownerDocument;
  const targets = new Map<string, string>();
  const numbers = new Intl.NumberFormat(locale);
  const items = new Map(
    scene.nodes.map((node, i) => [node.id, { node, index: i + 1 }]),
  );
  const edges = new Map(page.connections.map((edge) => [edge.id, edge]));
  const table = document.createElement('table');
  const title = translate(locale, 'ribbon.connections');
  table.setAttribute('aria-label', title);
  const header = table.createTHead().insertRow();
  for (const key of [
    'ports.sourceShape',
    'diagram.connectionName',
    'ports.targetShape',
  ] as const) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = translate(locale, key);
    header.append(th);
  }
  const body = table.createTBody();
  let total = 0,
    labelled = 0;
  function link(row: HTMLTableRowElement, id: string, text: string) {
    targets.set(id, text);
    const anchor = document.createElement('a');
    anchor.href = '#' + elementFragment(id);
    anchor.textContent = text;
    row.insertCell().append(anchor);
  }
  function name({
    node,
    index,
  }: {
    node: Scene['nodes'][number];
    index: number;
  }) {
    return (
      targets.get(node.id) ||
      displayLabel(node) ||
      translate(locale, 'htmlExport.viewer.untitledElement') +
        ' ' +
        numbers.format(index)
    );
  }
  for (const edge of scene.connections) {
    const pair = edges.get(edge.id);
    if (
      !pair?.sourceId ||
      !pair.targetId ||
      !groups.has(edge.id) ||
      edge.style.opacity === 0
    )
      continue;
    const source = items.get(pair.sourceId),
      target = items.get(pair.targetId);
    if (
      !source ||
      !target ||
      source.node.style.opacity === 0 ||
      target.node.style.opacity === 0 ||
      !groups.has(source.node.id) ||
      !groups.has(target.node.id)
    )
      continue;
    const row = body.insertRow(),
      label = edge.label.trim().replace(/\s+/gu, ' ').slice(0, 120);
    if (label) labelled++;
    else row.className = 'unlabelled';
    row.classList.add(...(classes.get(edge.id) ?? []));
    link(row, source.node.id, name(source));
    link(row, edge.id, numbers.format(++total) + (label ? ' · ' + label : ''));
    link(row, target.node.id, name(target));
    consume(row.outerHTML);
  }
  if (!total) return targets;
  const details = document.createElement('details'),
    summary = document.createElement('summary');
  details.className = 'connection-index';
  summary.textContent = title + ' (' + numbers.format(total) + ')';
  details.append(summary);
  if (labelled && labelled < total) {
    const filter = document.createElement('label'),
      box = document.createElement('input');
    box.type = 'checkbox';
    filter.append(box, translate(locale, 'htmlExport.viewer.labelledOnly'));
    details.append(filter);
  }
  const viewport = document.createElement('div');
  viewport.append(table);
  details.append(viewport);
  section.append(details);
  return targets;
}

function decorateDiagramElements(
  document: globalThis.Document,
  pages: Map<string, ExportedPage>,
  locale: string,
  consume: (size: string) => void,
): void {
  for (const { elements } of pages.values()) {
    for (const {
      group,
      label,
      stroke,
      fragment,
      target,
    } of elements.values()) {
      const destination = target ? linkDestination(target, pages) : null;
      if (!destination && !fragment) continue;
      const outline = group.querySelector(':scope > path');
      if (outline) {
        const area = document.createElementNS(svgNamespace, 'path');
        for (const attribute of ['d', 'transform', 'fill-rule']) {
          const value = outline.getAttribute(attribute);
          if (value) area.setAttribute(attribute, value);
        }
        area.setAttribute('class', stroke ? 'diagram-track' : 'diagram-area');
        area.setAttribute('aria-hidden', 'true');
        consume(area.outerHTML);
        outline.after(area);
      }
      if (fragment) {
        group.id = fragment;
        group.classList.add('diagram-target');
        group.setAttribute('tabindex', '-1');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', label);
      }
      if (!destination) continue;
      const link = document.createElementNS(svgNamespace, 'a');
      link.setAttribute('href', destination.href);
      link.setAttribute('tabindex', '0');
      const description = translate(
        locale,
        destination.external
          ? 'htmlExport.viewer.externalLink'
          : 'htmlExport.viewer.linkTo',
        {
          source: label,
          destination: destination.title,
        },
      );
      link.setAttribute('aria-label', description);
      const title = document.createElementNS(svgNamespace, 'title');
      title.textContent = description;
      link.append(title);
      if (destination.external) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
      consume(link.outerHTML);
      const dependencies =
        target?.type === 'element'
          ? pages.get(target.pageId)?.elements.get(target.elementId)?.classes
          : undefined;
      const area = group.querySelector(
        ':scope > .diagram-track,:scope > .diagram-area',
      );
      if (dependencies?.length && area) {
        // Keep the source artwork visible when a reader hides a link target.
        link.classList.add(...dependencies);
        group.append(link);
        link.append(area);
      } else {
        link.classList.add(...group.classList);
        group.before(link);
        link.append(group);
      }
    }
  }
}

export function sourcePages(
  project: Project,
  documentId: string,
  pageId: string,
  scope: HtmlExportScope,
) {
  const owner = project.documents.find(({ id }) => id === documentId);
  const page = owner?.pages.find(({ id }) => id === pageId);
  if (!owner || !page) throw new DiagramExportError('encoding');
  const docs = scope === 'project' ? project.documents : [owner];
  const title =
    scope === 'project'
      ? project.manifest.title
      : scope === 'document'
        ? owner.title
        : page.title;
  const count =
    scope === 'page'
      ? 1
      : docs.reduce((sum, item) => sum + item.pages.length, 0);
  if (count > maxHtmlExportPages) throw new DiagramExportError('limit');
  const pages =
    scope === 'page'
      ? [{ owner, page }]
      : docs.flatMap((owner) => owner.pages.map((page) => ({ owner, page })));
  return { title, pages };
}

function viewerDocument(
  title: string,
  locale: string,
  design?: HtmlViewerStyle,
): globalThis.Document {
  const result = document.implementation.createHTMLDocument(title);
  result.documentElement.lang = locale;
  result.documentElement.dir = locales[locale].direction;
  const css = result.documentElement.style;
  css.colorScheme = design?.dark ? 'dark' : 'light';
  for (const [role, color] of Object.entries(htmlViewerColors(design))) {
    css.setProperty('--viewer-' + role, color);
  }
  const charset = result.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const csp = result.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content =
    "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  const referrer = result.createElement('meta');
  referrer.name = 'referrer';
  referrer.content = 'no-referrer';
  const viewport = result.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  result.head.prepend(charset, csp, referrer, viewport);
  const style = result.createElement('style');
  style.textContent = viewerCss;
  result.head.append(style);
  const heading = result.createElement('h1');
  heading.textContent = title;
  result.body.append(heading);
  return result;
}

function contents(
  document: globalThis.Document,
  pages: { owner: Document; page: Page }[],
  grouped: boolean,
  locale: string,
): void {
  const nav = document.createElement('nav');
  nav.id = 'contents';
  const title = translate(locale, 'htmlExport.viewer.contents');
  nav.setAttribute('aria-label', title);
  const heading = document.createElement('strong');
  heading.textContent = title;
  const list = document.createElement('ol');
  nav.append(heading, list);
  let currentDocument = '';
  let pageList = list;
  for (const { owner, page } of pages) {
    if (grouped && owner.id !== currentDocument) {
      currentDocument = owner.id;
      const group = document.createElement('li');
      group.textContent = owner.title;
      pageList = document.createElement('ol');
      group.append(pageList);
      list.append(group);
    }
    const entry = document.createElement('li');
    const link = document.createElement('a');
    link.href = `#${pageFragment(page.id)}`;
    link.textContent = page.title;
    entry.append(link);
    pageList.append(entry);
  }
  document.body.append(nav);
}

export async function createHtmlExport(
  project: Project,
  documentId: string,
  pageId: string,
  scope: HtmlExportScope,
  locale: string,
  {
    style,
    includeValues = false,
    includeConnections = false,
    includeLayers = false,
    omittedLayers = new Set<string>(),
    includeExternal = true,
  }: HtmlExportOptions = {},
): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  filename: string;
  mimeType: 'text/html';
}> {
  try {
    const { title, pages } = sourcePages(project, documentId, pageId, scope);
    const viewLocale = resolveLocale(locale);
    const output = viewerDocument(title, viewLocale, style);
    const grouped = new Set(pages.map(({ owner }) => owner.id)).size > 1;
    if (pages.length > 1) contents(output, pages, grouped, viewLocale);
    const main = output.createElement('main');
    output.body.append(main);

    const selectedIds = new Set(pages.map(({ page }) => page.id));
    const linkedElements = new Map<string, Set<string>>();
    const { select, styles } = htmlSelection(project, omittedLayers);
    const entries = pages.map(({ owner, page: original }) => {
      const page = select(original);
      const links = pageLinks(project, page);
      if (!includeExternal)
        for (const [id, link] of links)
          if (link.state === 'ready' && link.target.type === 'url')
            links.delete(id);
      for (const link of links.values()) {
        if (
          link.state !== 'ready' ||
          link.target.type !== 'element' ||
          !selectedIds.has(link.target.pageId)
        )
          continue;
        const ids = linkedElements.get(link.target.pageId) ?? new Set<string>();
        ids.add(link.target.elementId);
        linkedElements.set(link.target.pageId, ids);
      }
      return { owner, page, links };
    });
    const encoder = new TextEncoder();
    let remaining = maxHtmlExportBytes;
    const consume = (source: number | string) => {
      remaining -=
        typeof source === 'number' ? source : encoder.encode(source).length;
      if (remaining < 0) throw new DiagramExportError('limit');
    };
    const exported = new Map<string, ExportedPage>();

    for (const { owner, page, links } of entries) {
      const section = output.createElement('section');
      section.id = pageFragment(page.id);
      section.tabIndex = -1;
      if (grouped) {
        const documentTitle = output.createElement('p');
        documentTitle.className = 'document-title';
        documentTitle.textContent = owner.title;
        section.append(documentTitle);
      }
      if (pages.length > 1 || page.title !== title) {
        const heading = output.createElement('h2');
        heading.id = `${section.id}-title`;
        heading.textContent = page.title;
        section.setAttribute('aria-labelledby', heading.id);
        section.append(heading);
      }
      main.append(section);

      const entry: ExportedPage = { title: page.title, elements: new Map() };
      exported.set(page.id, entry);
      try {
        // Give the Studio dialog a chance to paint progress between pages.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        const plan = planDiagramExport(
          page,
          styles,
          project.datasets,
          owner,
          project,
        );
        const groups = new Map<string, SVGGElement>();
        const svg = createDiagramSvg(
          plan,
          { background: 'white', locale: viewLocale },
          true,
          groups,
        );
        rebaseSvgReferences(svg, section.id);
        const classes = includeLayers
          ? layerControls(section, page, viewLocale, exported.size)
          : new Map<string, string[]>();
        for (const [id, group] of groups)
          group.classList.add(...(classes.get(id) ?? []));
        consume(serializeDiagramSvg(svg).byteLength);
        section.append(
          diagramViewport(output, svg, page, plan.bounds, viewLocale),
        );
        const indexed = includeConnections
          ? connectionIndex(
              section,
              page,
              plan.scene,
              groups,
              viewLocale,
              consume,
              classes,
            )
          : undefined;
        if (includeValues) {
          for (const node of plan.scene.nodes) {
            if (!node.chart || !groups.has(node.id)) continue;
            const table = chartTable(output, node.chart, viewLocale);
            if (!table) continue;
            table.classList.add(...(classes.get(node.id) ?? []));
            chartFilters(table, viewLocale);
            consume(table.outerHTML);
            section.append(table);
          }
        }
        for (const item of [...plan.scene.nodes, ...plan.scene.connections]) {
          const group = groups.get(item.id);
          if (!group) continue;
          const link = links.get(item.id);
          const linked =
            linkedElements.get(page.id)?.has(item.id) || indexed?.has(item.id);
          if (link?.state !== 'ready' && !linked) continue;
          const label =
            indexed?.get(item.id) ||
            displayLabel(item) ||
            translate(viewLocale, 'htmlExport.viewer.untitledElement');
          entry.elements.set(item.id, {
            group,
            classes: classes.get(item.id) ?? [],
            label,
            stroke:
              'path' in item ||
              item.kind === 'freehand' ||
              isDrawing(item.kind),
            ...(linked ? { fragment: elementFragment(item.id) } : {}),
            ...(link?.state === 'ready' ? { target: link.target } : {}),
          });
        }
      } catch (error) {
        if (!(
          error instanceof DiagramExportError &&
          error.code === 'empty' &&
          scope !== 'page'
        ))
          throw error;
        const blank = output.createElement('p');
        blank.textContent = translate(viewLocale, 'htmlExport.viewer.blank');
        section.append(blank);
      }
      if (pages.length > 1) {
        const back = output.createElement('a');
        back.href = '#contents';
        back.textContent = translate(
          viewLocale,
          'htmlExport.viewer.backToContents',
        );
        section.append(back);
      }
    }
    decorateDiagramElements(output, exported, viewLocale, consume);
    viewerControls(output, viewLocale, includeValues);
    const bytes = encoder.encode(
      `<!DOCTYPE html>${output.documentElement.outerHTML.replaceAll('\0', '\uFFFD')}`,
    );
    if (bytes.byteLength > maxHtmlExportBytes)
      throw new DiagramExportError('limit');
    return {
      bytes,
      filename: diagramExportFilename(title, 'html'),
      mimeType: 'text/html',
    };
  } catch (error) {
    if (error instanceof DiagramExportError) throw error;
    throw new DiagramExportError('encoding');
  }
}
