import { pageLinks, type Bounds } from '@koxora/editor-core';
import { safeExternalUrl, type Page, type Project } from '@koxora/project';
import type { jsPDF } from 'jspdf';
import {
  createDiagramSvg,
  DiagramExportError,
  diagramExportFilename,
  planDiagramExport,
  rasterizeDiagramSvg,
  serializeDiagramSvg,
  type DiagramExportPlan,
} from './diagram-export';

export interface PdfExportSelection {
  scope: 'page' | 'document';
  paper: 'a4' | 'letter';
  orientation: 'portrait' | 'landscape';
}

const pointsPerMillimeter = 72 / 25.4;
const paperSizes: Record<PdfExportSelection['paper'], [number, number]> = {
  a4: [210 * pointsPerMillimeter, 297 * pointsPerMillimeter],
  letter: [612, 792],
};
const margin = 12 * pointsPerMillimeter;
const pixelsPerPoint = 3;
const maxPages = 32;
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

function centeredFit(
  bounds: Bounds,
  paperWidth: number,
  paperHeight: number,
): Bounds & { scale: number } {
  const scale = Math.min(
    (paperWidth - margin * 2) / bounds.width,
    (paperHeight - margin * 2) / bounds.height,
  );
  const width = bounds.width * scale;
  const height = bounds.height * scale;
  return {
    x: (paperWidth - width) / 2,
    y: (paperHeight - height) / 2,
    width,
    height,
    scale,
  };
}

function addNodeLinks(
  pdf: jsPDF,
  project: Project,
  page: Page,
  plan: DiagramExportPlan,
  layout: ReturnType<typeof centeredFit>,
  pageNumbers: ReadonlyMap<string, number>,
): void {
  const links = pageLinks(project, page);
  for (const node of plan.scene.nodes) {
    const link = links.get(node.id);
    if (link?.state !== 'ready') continue;
    const { target } = link;
    const { x, y, width, height } = node.bounds;
    const rect = [
      layout.x + (x - plan.bounds.x) * layout.scale,
      layout.y + (y - plan.bounds.y) * layout.scale,
      width * layout.scale,
      height * layout.scale,
    ] as const;
    if (target.type === 'url') {
      const url = safeExternalUrl(target.url);
      if (url && /^https?:\/\//i.test(url)) pdf.link(...rect, { url });
    } else if (target.type === 'page') {
      const pageNumber = pageNumbers.get(target.pageId);
      if (pageNumber) pdf.link(...rect, { pageNumber, magFactor: 'Fit' });
    }
  }
}

export async function createPdfExport(
  project: Project,
  documentId: string,
  pageId: string,
  selection: PdfExportSelection,
  locale: string,
): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  filename: string;
  mimeType: 'application/pdf';
}> {
  try {
    const document = project.documents.find(({ id }) => id === documentId);
    const activePage = document?.pages.find(({ id }) => id === pageId);
    if (!document || !activePage) throw new DiagramExportError('encoding');
    const wholeDocument = selection.scope === 'document';
    const pages = wholeDocument ? document.pages : [activePage];
    if (pages.length > maxPages) throw new DiagramExportError('limit');
    const [portraitWidth, portraitHeight] = paperSizes[selection.paper];
    const landscape = selection.orientation === 'landscape';
    const [paperWidth, paperHeight] = landscape
      ? [portraitHeight, portraitWidth]
      : [portraitWidth, portraitHeight];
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
    const styles = [
      ...project.themes.flatMap((theme) => theme.styles),
      ...project.documents.flatMap((item) => item.styles),
    ];
    let svgBytes = 0;
    let rasterBytes = 0;
    for (const [index, page] of pages.entries()) {
      pdf.setPage(index + 1);
      let plan: DiagramExportPlan;
      try {
        plan = planDiagramExport(page, styles, project.datasets, document);
      } catch (error) {
        if (
          wholeDocument &&
          error instanceof DiagramExportError &&
          error.code === 'empty'
        )
          continue;
        throw error;
      }

      const root = createDiagramSvg(
        plan,
        { background: 'white', locale },
        true,
      );
      const layout = centeredFit(plan.bounds, paperWidth, paperHeight);
      const raster = [...root.querySelectorAll('text')].some((text) => {
        const decoration = text.getAttribute('text-decoration');
        return (
          !winAnsi.test(text.textContent ?? '') ||
          Boolean(decoration && decoration !== 'none')
        );
      });
      const size = {
        width: Math.max(1, Math.round(layout.width * pixelsPerPoint)),
        height: Math.max(1, Math.round(layout.height * pixelsPerPoint)),
      };
      if (raster) {
        root.setAttribute('width', String(size.width));
        root.setAttribute('height', String(size.height));
      } else prepareVectorText(root);
      const source = serializeDiagramSvg(root);
      svgBytes += source.byteLength;
      if (svgBytes > maxDocumentSvgBytes) throw new DiagramExportError('limit');
      if (raster) {
        const image = await rasterizeDiagramSvg(source, size, 'png');
        rasterBytes += image.byteLength;
        if (rasterBytes > maxDocumentRasterBytes)
          throw new DiagramExportError('limit');
        pdf.addImage(
          image,
          'PNG',
          layout.x,
          layout.y,
          layout.width,
          layout.height,
          `page-${index}`,
          'FAST',
        );
      } else {
        await svg.svg2pdf(root, pdf, {
          x: layout.x,
          y: layout.y,
          width: layout.width,
          height: layout.height,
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
      filename: diagramExportFilename(
        wholeDocument ? document.title : activePage.title,
        'pdf',
      ),
      mimeType: 'application/pdf',
    };
  } catch (error) {
    if (error instanceof DiagramExportError) throw error;
    throw new DiagramExportError('encoding');
  }
}
