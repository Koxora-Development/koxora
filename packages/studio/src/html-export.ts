import {
  pageLinks,
  sceneDisplayText,
  type Bounds,
  type LinkTarget,
} from '@koxora/editor-core';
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

export type HtmlExportScope = 'page' | 'document' | 'project';
export const maxHtmlExportPages = 32;
const maxHtmlExportBytes = 24 * 1024 * 1024;
const svgNamespace = 'http://www.w3.org/2000/svg';
const svgDataPrefix = 'data:image/svg+xml;base64,';

const viewerCss = `
  :root { background: #f3f5f8; color: #20233d; font: 1rem/1.5 system-ui, sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0 auto; max-width: 76rem; padding: clamp(1rem, 3vw, 2.5rem); overflow-wrap: anywhere; }
  h1, h2 { line-height: 1.2; margin: .25rem 0 1rem; }
  a { color: #21499f; }
  nav, section { background: #fff; border: 1px solid #d5dbe6; border-radius: .75rem; padding: clamp(1rem, 3vw, 1.5rem); }
  nav ol { padding-inline-start: 1.75rem; margin-block: .5rem; }
  section { margin-block-start: 1.25rem; scroll-margin-block: 1rem; }
  section:target { border-color: #2353c4; }
  .document-title { color: #4a5167; margin: 0; }
  .diagram { position: relative; margin-inline: auto; }
  .diagram img { display: block; width: 100%; height: auto; }
  .diagram-links { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .diagram-links a { cursor: pointer; }
  .link-box { fill: transparent; stroke: #2353c459; stroke-width: 1px; stroke-dasharray: 4 4; vector-effect: non-scaling-stroke; pointer-events: all; }
  .link-path { fill: none; stroke: transparent; stroke-width: 14px; vector-effect: non-scaling-stroke; pointer-events: stroke; }
  .diagram-links a:is(:hover, :focus) > .link-box { fill: #2353c421; stroke: #2353c4; stroke-width: 2px; }
  .diagram-links a:is(:hover, :focus) > .link-path { stroke: #2353c450; }
  .element-target { position: absolute; scroll-margin-block: 1rem; pointer-events: none; }
  .element-target:target { outline: 3px solid #2353c4; outline-offset: 3px; border-radius: .25rem; }
`;

type ElementRegion = { bounds: Bounds; label: string; path?: string };
type LinkRegion = ElementRegion & { target: LinkTarget };
type ExportedPage = {
  title: string;
  elements: Map<string, ElementRegion>;
  diagram?: { bounds: Bounds; host: HTMLElement; links: LinkRegion[] };
};

function svgData(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const source = reader.result;
      if (typeof source === 'string' && source.startsWith(svgDataPrefix))
        resolve(source);
      else reject(new DiagramExportError('encoding'));
    };
    reader.onerror = () => reject(new DiagramExportError('encoding'));
    reader.readAsDataURL(new Blob([bytes], { type: 'image/svg+xml' }));
  });
}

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
      return element
        ? {
            href: `#${elementFragment(target.elementId)}`,
            title: element.label,
            external: false,
          }
        : null;
    }
    case 'project':
      return null;
  }
}

function focusRegion(
  document: globalThis.Document,
  id: string,
  element: ElementRegion,
  diagram: Bounds,
): HTMLElement {
  const marker = document.createElement('span');
  marker.id = elementFragment(id);
  marker.className = 'element-target';
  marker.tabIndex = -1;
  marker.setAttribute('role', 'group');
  marker.setAttribute('aria-label', element.label);
  marker.style.left = `${((element.bounds.x - diagram.x) / diagram.width) * 100}%`;
  marker.style.top = `${((element.bounds.y - diagram.y) / diagram.height) * 100}%`;
  marker.style.width = `${(element.bounds.width / diagram.width) * 100}%`;
  marker.style.height = `${(element.bounds.height / diagram.height) * 100}%`;
  return marker;
}

function appendDiagramLinks(
  document: globalThis.Document,
  pages: Map<string, ExportedPage>,
  locale: string,
  consume: (bytes: number) => void,
  encoder: TextEncoder,
): void {
  for (const { diagram, elements } of pages.values()) {
    if (!diagram) continue;
    for (const [id, element] of elements) {
      const marker = focusRegion(document, id, element, diagram.bounds);
      consume(encoder.encode(marker.outerHTML).length);
      diagram.host.append(marker);
    }
    const overlay = document.createElementNS(svgNamespace, 'svg');
    const { x, y, width, height } = diagram.bounds;
    overlay.setAttribute('class', 'diagram-links');
    overlay.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
    overlay.setAttribute('role', 'group');
    overlay.setAttribute(
      'aria-label',
      translate(locale, 'htmlExport.viewer.diagramLinks'),
    );
    for (const region of diagram.links) {
      const destination = linkDestination(region.target, pages);
      if (!destination) continue;
      const link = document.createElementNS(svgNamespace, 'a');
      link.setAttribute('href', destination.href);
      link.setAttribute('tabindex', '0');
      const label = translate(
        locale,
        destination.external
          ? 'htmlExport.viewer.externalLink'
          : 'htmlExport.viewer.linkTo',
        {
          source: region.label,
          destination: destination.title,
        },
      );
      link.setAttribute('aria-label', label);
      const title = document.createElementNS(svgNamespace, 'title');
      title.textContent = label;
      link.append(title);
      if (destination.external) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
      if (region.path) {
        const path = document.createElementNS(svgNamespace, 'path');
        path.setAttribute('class', 'link-path');
        path.setAttribute('d', region.path);
        link.append(path);
      } else {
        const box = document.createElementNS(svgNamespace, 'rect');
        box.setAttribute('class', 'link-box');
        for (const [key, value] of Object.entries(region.bounds))
          box.setAttribute(key, String(value));
        link.append(box);
      }
      consume(encoder.encode(link.outerHTML).length);
      overlay.append(link);
    }
    if (overlay.firstElementChild) diagram.host.append(overlay);
  }
}

function sourcePages(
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

function viewerDocument(title: string, locale: string): globalThis.Document {
  const result = document.implementation.createHTMLDocument(title);
  result.documentElement.lang = locale;
  result.documentElement.dir = locales[locale].direction;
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
): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  filename: string;
  mimeType: 'text/html';
}> {
  try {
    const { title, pages } = sourcePages(project, documentId, pageId, scope);
    const viewLocale = resolveLocale(locale);
    const output = viewerDocument(title, viewLocale);
    const grouped = new Set(pages.map(({ owner }) => owner.id)).size > 1;
    if (pages.length > 1) contents(output, pages, grouped, viewLocale);
    const main = output.createElement('main');
    output.body.append(main);

    const selectedIds = new Set(pages.map(({ page }) => page.id));
    const linkedElements = new Map<string, Set<string>>();
    const entries = pages.map(({ owner, page }) => {
      const links = pageLinks(project, page);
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
    const styles = [
      ...project.themes.flatMap(({ styles }) => styles),
      ...project.documents.flatMap(({ styles }) => styles),
    ];
    const encoder = new TextEncoder();
    let remaining = maxHtmlExportBytes;
    const consume = (size: number) => {
      remaining -= size;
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
        const plan = planDiagramExport(page, styles, project.datasets);
        const svg = createDiagramSvg(
          plan,
          { background: 'white', locale: viewLocale },
          true,
        );
        const bytes = serializeDiagramSvg(svg);
        consume(svgDataPrefix.length + 4 * Math.ceil(bytes.byteLength / 3));
        const host = output.createElement('div');
        host.className = 'diagram';
        host.style.maxWidth = `${plan.bounds.width}px`;
        const image = output.createElement('img');
        image.width = plan.bounds.width;
        image.height = plan.bounds.height;
        image.alt = page.title;
        image.src = await svgData(bytes);
        host.append(image);
        section.append(host);
        const regions: LinkRegion[] = [];
        const items = [...plan.scene.nodes, ...plan.scene.connections].sort(
          (a, b) => a.paintOrder - b.paintOrder,
        );
        for (const item of items) {
          const link = links.get(item.id);
          const linked = linkedElements.get(page.id)?.has(item.id);
          if (link?.state !== 'ready' && !linked) continue;
          const label =
            sceneDisplayText(item).trim().replace(/\s+/gu, ' ').slice(0, 120) ||
            translate(viewLocale, 'htmlExport.viewer.untitledElement');
          const region: ElementRegion = {
            bounds: item.bounds,
            label,
            ...('path' in item ? { path: item.path } : {}),
          };
          if (linked) entry.elements.set(item.id, region);
          if (link?.state === 'ready')
            regions.push({ ...region, target: link.target });
        }
        entry.diagram = { bounds: plan.bounds, host, links: regions };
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
    appendDiagramLinks(output, exported, viewLocale, consume, encoder);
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
