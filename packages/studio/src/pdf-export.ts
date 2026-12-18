import { pageLinks } from '@koxora/editor-core';
import {
  safeExternalUrl,
  type Document,
  type Page,
  type Project,
  type Style,
} from '@koxora/project';
import type { jsPDF } from 'jspdf';
import {
  DiagramExportError,
  diagramExportFilename,
  planDiagramExport,
  prepareRasterFonts,
  paintRasterFonts,
  rasterizeDiagramSvg,
  serializeDiagramSvg,
  type DiagramExportPlan,
} from './diagram-export';
import {
  layoutPrintPage,
  maxPrintPages,
  printLinkBounds,
  printRasterSize,
  selectPrintPages,
  type PrintSelection,
} from './print-layout';
import { createPrintPageSvg } from './print-page-svg';

const maxDocumentSvgBytes = 24 * 1024 * 1024;
const maxDocumentRasterBytes = 24 * 1024 * 1024;
const maxPdfBytes = 64 * 1024 * 1024;

// Standard PDF fonts use WinAnsi. Preserve other scripts using the browser's
// font selection and shaping on the affected page.
const winAnsi =
  /^[\t\n\r\u0020-\u007e\u00a0-\u00ffŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™]*$/u;

function prepareVectorText(root: SVGSVGElement) {
  for (const text of root.querySelectorAll('text')) {
    // The converter reads alignment-baseline for labels such as chart ticks.
    const baseline = text.getAttribute('dominant-baseline');
    if (baseline && !text.hasAttribute('alignment-baseline'))
      text.setAttribute('alignment-baseline', baseline);
    // The standard PDF fonts have regular and bold variants.
    const weight = text.getAttribute('font-weight');
    if (weight && /^\d+$/.test(weight))
      text.setAttribute('font-weight', Number(weight) >= 600 ? '700' : '400');
    if (text.getAttribute('paint-order') !== 'stroke') continue;
    // The converter strokes after filling by default, which can cover the
    // label inside its white outline. Draw both operations in the SVG order.
    const outline = text.cloneNode(true) as SVGTextElement;
    outline.removeAttribute('paint-order');
    outline.setAttribute('fill', 'none');
    text.removeAttribute('paint-order');
    text.removeAttribute('stroke');
    text.removeAttribute('stroke-width');
    text.before(outline);
  }
}

function addNodeLinks(
  pdf: jsPDF,
  project: Project,
  page: Page,
  plan: DiagramExportPlan,
  layout: ReturnType<typeof layoutPrintPage>,
  pageNumbers: ReadonlyMap<string, number>,
): void {
  const links = pageLinks(project, page);
  for (const node of plan.scene.nodes) {
    const link = links.get(node.id);
    if (link?.state !== 'ready') continue;
    const bounds = printLinkBounds(node.bounds, plan.bounds, layout);
    if (!bounds) continue;
    const { x, y, width, height } = bounds;
    const { target } = link;
    if (target.type === 'url') {
      const url = safeExternalUrl(target.url);
      if (url && /^https?:\/\//i.test(url))
        pdf.link(x, y, width, height, { url });
    } else if (target.type === 'page') {
      const pageNumber = pageNumbers.get(target.pageId);
      if (pageNumber)
        pdf.link(x, y, width, height, { pageNumber, magFactor: 'Fit' });
    }
  }
}

interface PrintSource {
  document: Document;
  pages: readonly Page[];
  title: string;
  styles: Style[];
}

function printSource(
  project: Project,
  documentId: string,
  pageId: string,
  selection: PrintSelection,
): PrintSource {
  const document = project.documents.find(({ id }) => id === documentId);
  const activePage = document?.pages.find(({ id }) => id === pageId);
  if (!document || !activePage) throw new DiagramExportError('encoding');
  const pages = selectPrintPages(document.pages, pageId, selection);
  if (pages.length === 0) throw new DiagramExportError('empty');
  if (pages.length > maxPrintPages) throw new DiagramExportError('limit');
  return {
    document,
    pages,
    title: selection.scope === 'page' ? activePage.title : document.title,
    styles: [
      ...project.themes.flatMap((theme) => theme.styles),
      ...project.documents.flatMap((item) => item.styles),
    ],
  };
}

function printPage(
  project: Project,
  source: PrintSource,
  page: Page,
  selection: PrintSelection,
  locale: string,
  allowEmpty: boolean,
) {
  let plan: DiagramExportPlan | null = null;
  try {
    plan = planDiagramExport(
      page,
      source.styles,
      project.datasets,
      source.document,
      project,
    );
  } catch (error) {
    if (
      !allowEmpty ||
      !(error instanceof DiagramExportError) ||
      error.code !== 'empty'
    )
      throw error;
  }
  return { plan, ...createPrintPageSvg(plan, selection, locale) };
}

export function createPrintPreview(
  project: Project,
  documentId: string,
  pageId: string,
  selection: PrintSelection,
  pageIndex: number,
  locale: string,
) {
  const source = printSource(project, documentId, pageId, selection);
  const page = source.pages[pageIndex];
  if (!page) throw new DiagramExportError('encoding');
  const { root, layout } = printPage(
    project,
    source,
    page,
    selection,
    locale,
    true,
  );
  return {
    svg: new TextDecoder().decode(serializeDiagramSvg(root)),
    ...layout.paper,
    title: page.title,
    clipped: layout.clipped,
  };
}

export function createPrintDocumentSheets(
  project: Project,
  documentId: string,
  pageId: string,
  selection: PrintSelection,
  locale: string,
) {
  const source = printSource(project, documentId, pageId, selection);
  const decoder = new TextDecoder();
  let svgBytes = 0;
  return source.pages.map((page) => {
    const { root, layout } = printPage(
      project,
      source,
      page,
      selection,
      locale,
      selection.scope !== 'page',
    );
    const bytes = serializeDiagramSvg(root);
    svgBytes += bytes.byteLength;
    if (svgBytes > maxDocumentSvgBytes) throw new DiagramExportError('limit');
    return { svg: decoder.decode(bytes), ...layout.paper };
  });
}

export async function createPdfExport(
  project: Project,
  documentId: string,
  pageId: string,
  selection: PrintSelection,
  locale: string,
): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  filename: string;
  mimeType: 'application/pdf';
}> {
  try {
    const job = printSource(project, documentId, pageId, selection);
    const { pages } = job;
    const { width: paperWidth, height: paperHeight } = layoutPrintPage(
      null,
      selection,
    ).paper;
    const [engine, svg] = await Promise.all([
      import('jspdf'),
      import('svg2pdf.js'),
    ]);
    const pdf = new engine.jsPDF({
      orientation: selection.orientation,
      unit: 'pt',
      format: [paperWidth, paperHeight],
      compress: true,
      putOnlyUsedFonts: true,
    });
    const pageNumbers = new Map(
      pages.map((page, index) => [page.id, index + 1]),
    );
    for (let index = 1; index < pages.length; index++)
      pdf.addPage([paperWidth, paperHeight], selection.orientation);
    let svgBytes = 0;
    let rasterBytes = 0;
    for (const [index, page] of pages.entries()) {
      pdf.setPage(index + 1);
      const {
        plan,
        root: initial,
        layout,
      } = printPage(
        project,
        job,
        page,
        selection,
        locale,
        selection.scope !== 'page',
      );
      if (!plan) continue;
      const useFonts = await prepareRasterFonts(initial);
      const root = useFonts
        ? createPrintPageSvg(plan, selection, locale).root
        : initial;
      const raster =
        useFonts ||
        !!root.querySelector('image') ||
        [...root.querySelectorAll('text')].some((text) => {
          const decoration = text.getAttribute('text-decoration');
          return (
            !winAnsi.test(text.textContent ?? '') ||
            Boolean(decoration && decoration !== 'none')
          );
        });
      const size = raster ? printRasterSize(paperWidth, paperHeight) : null;
      if (size) {
        if (useFonts)
          paintRasterFonts(
            root,
            (size.width / paperWidth) * (layout.artwork?.scale ?? 1),
          );
        root.setAttribute('width', String(size.width));
        root.setAttribute('height', String(size.height));
      } else prepareVectorText(root);
      const source = serializeDiagramSvg(root);
      svgBytes += source.byteLength;
      if (svgBytes > maxDocumentSvgBytes) throw new DiagramExportError('limit');
      if (size) {
        const image = await rasterizeDiagramSvg(source, size, 'png');
        rasterBytes += image.byteLength;
        if (rasterBytes > maxDocumentRasterBytes)
          throw new DiagramExportError('limit');
        pdf.addImage(
          image,
          'PNG',
          0,
          0,
          paperWidth,
          paperHeight,
          `page-${index}`,
          'FAST',
        );
      } else {
        await svg.svg2pdf(root, pdf, {
          x: 0,
          y: 0,
          width: paperWidth,
          height: paperHeight,
          loadExternalStyleSheets: false,
        });
      }
      addNodeLinks(pdf, project, page, plan, layout, pageNumbers);
    }

    const bytes = new Uint8Array(pdf.output('arraybuffer'));
    if (bytes.byteLength > maxPdfBytes) throw new DiagramExportError('limit');
    // jsPDF defaults to 1.3. Soft masks and opacity require 1.4. The
    // same-length header update preserves the cross-reference byte offsets.
    if (String.fromCharCode(...bytes.subarray(0, 8)) === '%PDF-1.3')
      bytes[7] = '4'.charCodeAt(0);
    return {
      bytes,
      filename: diagramExportFilename(job.title, 'pdf'),
      mimeType: 'application/pdf',
    };
  } catch (error) {
    if (error instanceof DiagramExportError) throw error;
    throw new DiagramExportError('encoding');
  }
}
