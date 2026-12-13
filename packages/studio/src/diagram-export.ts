import {
  assertEditableElement,
  buildScene,
  layerStates,
  LINK_KEY,
  MAX_CHART_ROWS,
  type Bounds,
  type Scene,
} from '@koxora/editor-core';
import type { Dataset, Document, Page, Style } from '@koxora/project';
import {
  convertExportRichText,
  DiagramExportTextLimit,
  positionExportText,
} from './diagram-export-text';
import { renderStaticScene } from './svg-renderer';

const svgNamespace = 'http://www.w3.org/2000/svg';
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace';
const padding = 24;
const maxElements = 4_000;
const maxTextUnits = 200_000;
const maxGeometryUnits = 100_000;
const maxSvgDimension = 65_536;
const maxRasterDimension = 8_192;
const maxRasterPixels = 16_777_216;
const maxSvgBytes = 16 * 1024 * 1024;
const maxRasterBytes = 64 * 1024 * 1024;
const imageFormats = {
  svg: { extension: 'svg', mimeType: 'image/svg+xml' },
  png: { extension: 'png', mimeType: 'image/png' },
  jpeg: { extension: 'jpg', mimeType: 'image/jpeg' },
} as const;

export type DiagramImageFormat = keyof typeof imageFormats;
export type DiagramExportScale = 1 | 2 | 3;
export type DiagramExportBackground = 'transparent' | 'page' | 'white';
type ExportWarning = 'richText' | 'unsupported' | 'content';

export interface DiagramExportPlan {
  title: string;
  bounds: Bounds;
  elementCount: number;
  warnings: readonly ExportWarning[];
  scene: Scene;
}

interface ExportPalette {
  ink: string;
  surface: string;
  muted: string;
  canvas: string;
}

export class DiagramExportError extends Error {
  constructor(public readonly code: 'empty' | 'limit' | 'encoding') {
    super(code);
  }
}

function exportedBounds(scene: Scene): Bounds {
  const bounds = scene.bounds;
  if (!bounds) throw new DiagramExportError('empty');
  const x = Math.floor(bounds.x) - padding;
  const y = Math.floor(bounds.y) - padding;
  const width = Math.ceil(bounds.x + bounds.width) + padding - x;
  const height = Math.ceil(bounds.y + bounds.height) + padding - y;
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    width > maxSvgDimension ||
    height > maxSvgDimension
  )
    throw new DiagramExportError('limit');
  return { x, y, width, height };
}

export function planDiagramExport(
  page: Page,
  styles: Style[],
  datasets: readonly Dataset[],
  interactions?: Pick<Document, 'actions' | 'animations'>,
): DiagramExportPlan {
  const layers = layerStates(page.layers);
  const visibleNodes = page.nodes.filter(
    (item) => layers.get(item.layerId)?.visible,
  );
  const visibleIds = new Set(visibleNodes.map(({ id }) => id));
  const visibleConnections = page.connections.filter(
    (item) =>
      layers.get(item.layerId)?.visible &&
      (!item.sourceId || visibleIds.has(item.sourceId)) &&
      (!item.targetId || visibleIds.has(item.targetId)),
  );
  if (visibleNodes.length + visibleConnections.length > maxElements)
    throw new DiagramExportError('limit');

  const scene = buildScene(page, styles, datasets);
  const bounds = exportedBounds(scene);
  let geometryUnits = 0;
  let textUnits = 0;
  let richText = false;
  for (const node of scene.nodes) {
    textUnits += node.label.length;
    geometryUnits += node.strokePoints?.length ?? 0;
    const regions = node.textRegions;
    if (regions?.type === 'container') {
      textUnits += regions.title.length;
      richText ||= !!regions.titleRichText;
    }
    if (regions?.type === 'table') {
      for (const row of regions.cells) {
        geometryUnits += row.length;
        for (const cell of row) textUnits += cell.length;
      }
      richText ||= !!regions.cellRichText?.some((row) => row.some(Boolean));
    }
    if (node.chart) {
      geometryUnits += Math.min(node.chart.rowCount, MAX_CHART_ROWS) * 3;
      for (const point of node.chart.points) textUnits += point.label.length;
      if (node.chart.bubble)
        textUnits +=
          node.chart.categoryLabel.length +
          node.chart.valueLabel.length +
          node.chart.bubble.sizeLabel.length;
      if (node.chart.radar) {
        const { axes, series } = node.chart.radar;
        geometryUnits += axes.length * (series.length + 5);
        for (const axis of axes) textUnits += axis.length;
      }
    }
    richText ||= !!node.richText;
  }
  for (const edge of scene.connections) {
    geometryUnits += edge.points.length;
    textUnits += edge.label.length;
    richText ||= !!edge.richText;
  }
  if (textUnits > maxTextUnits || geometryUnits > maxGeometryUnits)
    throw new DiagramExportError('limit');

  const warnings: ExportWarning[] = [];
  if (richText) warnings.push('richText');
  const renderedIds = new Set(
    [...scene.nodes, ...scene.connections].map(({ id }) => id),
  );
  const visibleItems = [...visibleNodes, ...visibleConnections];
  if (
    visibleItems.some((item) => {
      if (!renderedIds.has(item.id)) return false;
      try {
        assertEditableElement(item);
        return false;
      } catch {
        return true;
      }
    })
  )
    warnings.push('unsupported');
  const elementCount = scene.nodes.length + scene.connections.length;
  if (
    elementCount < visibleItems.length ||
    visibleItems.some((item) => item.extensions[LINK_KEY] !== undefined) ||
    interactions?.actions.some(({ targetId }) => renderedIds.has(targetId)) ||
    interactions?.animations.some(({ targetId }) =>
      renderedIds.has(targetId),
    ) ||
    visibleNodes.some(({ assetIds }) => assetIds.length) ||
    Object.keys(page.presentation).length
  )
    warnings.push('content');
  return { title: page.title, bounds, elementCount, warnings, scene };
}

export function diagramExportSize(
  plan: DiagramExportPlan,
  scale: DiagramExportScale,
  format: DiagramImageFormat = 'png',
): { width: number; height: number } {
  const factor = format === 'svg' ? 1 : scale;
  const width = plan.bounds.width * factor;
  const height = plan.bounds.height * factor;
  if (format !== 'svg') checkRasterSize(width, height);
  return { width, height };
}

function checkRasterSize(width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > maxRasterDimension ||
    height > maxRasterDimension ||
    width * height > maxRasterPixels
  )
    throw new DiagramExportError('limit');
}

const tags = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'title',
  'desc',
  'defs',
  'clipPath',
]);
const attributes = new Set([
  'id',
  'viewBox',
  'preserveAspectRatio',
  'overflow',
  'transform',
  'd',
  'x',
  'y',
  'dx',
  'dy',
  'width',
  'height',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x1',
  'x2',
  'y1',
  'y2',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'clip-path',
  'clipPathUnits',
  'opacity',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'text-decoration',
  'paint-order',
  'direction',
  'unicode-bidi',
  'textLength',
  'lengthAdjust',
  'role',
  'aria-label',
  'aria-labelledby',
  'aria-describedby',
]);

function xmlText(value: string): string {
  return value.replace(
    /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
    '\ufffd',
  );
}

function themeColor(value: string | undefined, fallback: string): string {
  const color = value?.trim() ?? '';
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : fallback;
}

function portableSvg(
  root: SVGSVGElement,
  { palette, background }: DiagramSvgOptions,
): void {
  const theme = background === 'white' ? undefined : palette;
  const colors = new Map([
    ['var(--ink)', themeColor(theme?.ink, '#20233d')],
    ['var(--surface)', themeColor(theme?.surface, '#ffffff')],
    ['var(--surface-muted)', themeColor(theme?.muted, '#eff0f8')],
  ]);
  root
    .querySelectorAll('.stroke-hit,.connection-hit')
    .forEach((hit) => hit.remove());
  for (const element of root.querySelectorAll('*')) {
    if (element.namespaceURI !== svgNamespace || !tags.has(element.localName))
      throw new DiagramExportError('encoding');
    if (element.localName === 'text') {
      if (
        element.classList.contains('scene-edge-label') ||
        element.classList.contains('scene-standalone-label')
      ) {
        element.setAttribute('paint-order', 'stroke');
        element.setAttribute('stroke', '#ffffff');
        element.setAttribute(
          'stroke-width',
          element.classList.contains('scene-edge-label') ? '4' : '3',
        );
        element.setAttribute('stroke-linejoin', 'round');
      }
      if (
        element.classList.contains('scene-label') ||
        element.classList.contains('scene-edge-label')
      )
        element.setAttribute('unicode-bidi', 'plaintext');
    }
    for (const attribute of Array.from(element.attributes)) {
      const { name, value, namespaceURI } = attribute;
      if (
        namespaceURI === xmlNamespace &&
        name === 'xml:space' &&
        value === 'preserve'
      )
        continue;
      if (namespaceURI || !attributes.has(name)) {
        element.removeAttributeNode(attribute);
        continue;
      }
      if (name === 'fill' || name === 'stroke') {
        const paint = colors.get(value) ?? value;
        if (
          !/^(?:#[0-9a-f]{3,8}|none|transparent|rgba?\([0-9.,% /+-]+\))$/i.test(
            paint,
          )
        )
          throw new DiagramExportError('encoding');
        attribute.value = paint;
      } else if (name === 'clip-path' && !/^url\(#[\w.-]+\)$/.test(value)) {
        throw new DiagramExportError('encoding');
      } else attribute.value = xmlText(value);
    }
  }
  const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const node = text.currentNode;
    node.nodeValue = xmlText(node.nodeValue ?? '');
  }
}

export function createDiagramSvg(
  plan: DiagramExportPlan,
  options: DiagramSvgOptions,
  standalone: boolean,
  groups?: Map<string, SVGGElement>,
): SVGSVGElement {
  const root = document.createElementNS(svgNamespace, 'svg');
  const { x, y, width, height } = plan.bounds;
  root.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  root.setAttribute('role', 'img');
  const title = document.createElementNS(svgNamespace, 'title');
  title.textContent = plan.title;
  root.append(title);
  if (options.background !== 'transparent') {
    const background = document.createElementNS(svgNamespace, 'rect');
    for (const [name, value] of Object.entries({ x, y, width, height }))
      background.setAttribute(name, String(value));
    background.setAttribute(
      'fill',
      options.background === 'page'
        ? themeColor(options.palette?.canvas, '#ffffff')
        : '#ffffff',
    );
    root.append(background);
  }
  const drawing = renderStaticScene(plan.scene, options.locale);
  if (groups) {
    for (const group of drawing.children) {
      if (!(group instanceof SVGGElement)) continue;
      const id =
        group.getAttribute('data-node-id') ??
        group.getAttribute('data-connection-id');
      if (id) groups.set(id, group);
    }
  }
  root.append(drawing);
  try {
    convertExportRichText(root);
  } catch (error) {
    if (error instanceof DiagramExportTextLimit)
      throw new DiagramExportError('limit');
    throw error;
  }
  if (standalone) {
    positionExportText(root);
    const clips = root.querySelectorAll('clipPath');
    if (clips.length) {
      // Some image readers paint clipping geometry outside a defs element.
      const definitions = document.createElementNS(svgNamespace, 'defs');
      definitions.append(...clips);
      root.insertBefore(definitions, title.nextSibling);
    }
  }
  portableSvg(root, options);
  return root;
}

export function serializeDiagramSvg(root: SVGSVGElement) {
  const bytes = new TextEncoder().encode(
    new XMLSerializer().serializeToString(root),
  );
  if (bytes.byteLength > maxSvgBytes) throw new DiagramExportError('limit');
  return bytes;
}

function dataUrl(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new DiagramExportError('encoding'));
    reader.readAsDataURL(
      new Blob([bytes], { type: 'image/svg+xml;charset=utf-8' }),
    );
  });
}

export async function rasterizeDiagramSvg(
  source: Uint8Array<ArrayBuffer>,
  size: { width: number; height: number },
  format: Exclude<DiagramImageFormat, 'svg'>,
): Promise<Uint8Array<ArrayBuffer>> {
  checkRasterSize(size.width, size.height);
  const url = await dataUrl(source);
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new DiagramExportError('encoding'));
    image.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new DiagramExportError('encoding');
    // JPEG composites any uncovered or translucent areas onto white.
    if (format === 'jpeg') {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, size.width, size.height);
    }
    context.drawImage(image, 0, 0, size.width, size.height);
    const { mimeType } = imageFormats[format];
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mimeType, format === 'jpeg' ? 0.92 : undefined),
    );
    if (blob?.type !== mimeType) throw new DiagramExportError('encoding');
    if (blob.size > maxRasterBytes) throw new DiagramExportError('limit');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

interface DiagramSvgOptions {
  background: DiagramExportBackground;
  locale: string;
  palette?: ExportPalette;
}

interface DiagramExportOptions extends DiagramSvgOptions {
  format: DiagramImageFormat;
  scale: DiagramExportScale;
  palette: ExportPalette;
}

export function diagramExportFilename(title: string, extension: string) {
  const name = Array.from(title)
    .slice(0, 100)
    .join('')
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return `koxora-${name || 'page'}.${extension}`;
}

export async function createDiagramExport(
  plan: DiagramExportPlan,
  options: DiagramExportOptions,
): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  filename: string;
  mimeType: string;
}> {
  try {
    const { format, scale } = options;
    const size = diagramExportSize(plan, scale, format);
    const background =
      format === 'jpeg' && options.background === 'transparent'
        ? 'white'
        : options.background;
    const root = createDiagramSvg(
      plan,
      { ...options, background },
      format === 'svg',
    );
    const source = serializeDiagramSvg(root);
    const { extension, mimeType } = imageFormats[format];
    return {
      bytes:
        format === 'svg'
          ? source
          : await rasterizeDiagramSvg(source, size, format),
      filename: diagramExportFilename(plan.title, extension),
      mimeType,
    };
  } catch (error) {
    if (error instanceof DiagramExportError) throw error;
    throw new DiagramExportError('encoding');
  }
}
