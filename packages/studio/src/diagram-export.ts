import {
  assertEditableElement,
  fontStack,
  buildScene,
  layerStates,
  LINK_KEY,
  MAX_CHART_ROWS,
  type Bounds,
  type Scene,
} from '@koxora/editor-core';
import {
  ARTWORK_KEY,
  BUNDLED_FONT_KEYS,
  isLocalFontId,
  type Dataset,
  type Document,
  type Page,
  type Project,
  type Style,
} from '@koxora/project';
import {
  convertExportRichText,
  DiagramExportTextLimit,
  positionExportText,
} from './diagram-export-text';
import { restoreLocalFonts } from './local-fonts';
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
  resources?: Pick<Project, 'assets' | 'files'>,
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

  const scene = buildScene(page, styles, datasets, resources);
  const bounds = exportedBounds(scene);
  let geometryUnits = 0;
  let textUnits = 0;
  let richText = false;
  let artworkBytes = 0;
  for (const node of scene.nodes) {
    if (node.artwork?.type === 'png') artworkBytes += node.artwork.url.length;
    if (artworkBytes > maxSvgBytes) throw new DiagramExportError('limit');
    textUnits += node.label.length;
    geometryUnits +=
      (node.strokePoints?.length ?? 0) *
      (node.strokePoints?.[0]?.width ? 4 : 1);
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
    visibleNodes.some(
      ({ assetIds, extensions }) =>
        assetIds.length && (!resources || !extensions[ARTWORK_KEY]),
    ) ||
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
  'image',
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
        if (!element.hasAttribute('stroke'))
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
      if (!namespaceURI && name === 'href' && element.localName === 'image') {
        if (
          !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(
            value,
          )
        )
          throw new DiagramExportError('encoding');
        continue;
      }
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
  // HTML also reuses this DOM after serialization. Keep profile identifiers
  // out of both forms of the portable drawing.
  for (const element of root.querySelectorAll('[font-family]')) {
    if (isLocalFontId(firstFamily(element)))
      element.setAttribute('font-family', fontStack('sans'));
  }
  const bytes = new TextEncoder().encode(
    new XMLSerializer().serializeToString(root),
  );
  if (bytes.byteLength > maxSvgBytes) throw new DiagramExportError('limit');
  return bytes;
}

const bundledNames = new Map(
  BUNDLED_FONT_KEYS.map((key) => [
    fontStack(key).split(',')[0].replaceAll('"', ''),
    key,
  ]),
);

function firstFamily(element: Element | null) {
  return element
    ?.getAttribute('font-family')
    ?.split(',')[0]
    .replaceAll('"', '')
    .trim();
}

function rasterFamily(label: SVGTextElement) {
  // Charts set the family on the enclosing SVG, rich text on each text run.
  const family = firstFamily(label.closest('[font-family]'));
  return family && (bundledNames.has(family) || isLocalFontId(family))
    ? family
    : undefined;
}

/** Load only faces used in this page, before measuring the final line layout. */
export async function prepareRasterFonts(root: SVGSVGElement) {
  const samples = new Map<string, string[]>();
  for (const label of root.querySelectorAll('text')) {
    const family = rasterFamily(label);
    if (!family || !label.textContent) continue;
    const values = samples.get(family) ?? [];
    values.push(label.textContent);
    samples.set(family, values);
  }
  if (!samples.size) return false;
  await restoreLocalFonts();
  await Promise.all(
    [...samples].map(([family, values]) =>
      document.fonts.load(`16px "${family}"`, values.join('')),
    ),
  );
  return true;
}

/**
 * An SVG loaded into an Image has its own font set. Paint affected lines with
 * the live document's faces first. Only temporary PNG pixels cross that
 * boundary. Never read or serialize the underlying font file here.
 */
export function paintRasterFonts(root: SVGSVGElement, density: number) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new DiagramExportError('encoding');
  const scale = Math.max(1, Math.min(32, density));
  let pixels = 0,
    encoded = 0,
    count = 0;
  try {
    for (const label of root.querySelectorAll('text')) {
      const family = rasterFamily(label);
      const text = label.textContent;
      if (!family || !text) continue;
      const attr = (name: string) => label.getAttribute(name);
      const size = parseFloat(attr('font-size') ?? '16');
      const font = `${attr('font-style') ?? 'normal'} ${attr('font-weight') ?? '400'} ${size}px ${fontStack(bundledNames.get(family) ?? family)}`;
      const direction = attr('direction') === 'rtl' ? 'rtl' : 'ltr';
      context.font = font;
      context.direction = direction;
      context.textAlign = 'left';
      const metrics = context.measureText(text);
      const anchor = attr('text-anchor');
      const start =
        anchor === 'middle'
          ? metrics.width / 2
          : (anchor === 'end') !== (direction === 'rtl')
            ? metrics.width
            : 0;
      const central = attr('dominant-baseline') === 'central';
      const offset = central
        ? (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
        : 0;
      const stroke = attr('stroke');
      const lineWidth = Number(attr('stroke-width'));
      const pad = 2 + lineWidth / 2;
      const left = Math.floor(
        -Math.max(0, metrics.actualBoundingBoxLeft) - pad,
      );
      const top = Math.floor(
        -Math.max(0, metrics.actualBoundingBoxAscent) - pad,
      );
      const width = Math.ceil(
        Math.max(metrics.width, metrics.actualBoundingBoxRight) + pad - left,
      );
      const height = Math.ceil(
        Math.max(size * 0.2, metrics.actualBoundingBoxDescent) + pad - top,
      );
      const w = Math.ceil(width * scale),
        h = Math.ceil(height * scale);
      checkRasterSize(w, h);
      pixels += w * h;
      if (++count > 4096 || pixels > maxRasterPixels)
        throw new DiagramExportError('limit');
      canvas.width = w;
      canvas.height = h;
      context.scale(w / width, h / height);
      context.font = font;
      context.direction = direction;
      context.textAlign = 'left';
      context.fillStyle = attr('fill') ?? '#000000';
      if (stroke && stroke !== 'none' && lineWidth > 0) {
        context.lineJoin = 'round';
        context.strokeStyle = stroke;
        context.lineWidth = lineWidth;
        context.strokeText(text, -left, -top);
      }
      context.fillText(text, -left, -top);
      if (attr('text-decoration') === 'underline')
        context.fillRect(
          -left,
          size * 0.08 - top,
          metrics.width,
          Math.max(0.5, size / 16),
        );
      const url = canvas.toDataURL('image/png');
      if (!url.startsWith('data:image/png;base64,'))
        throw new DiagramExportError('encoding');
      encoded += url.length;
      if (encoded > maxSvgBytes) throw new DiagramExportError('limit');
      const image = document.createElementNS(svgNamespace, 'image');
      image.setAttribute('href', url);
      image.setAttribute('preserveAspectRatio', 'none');
      image.setAttribute('x', String(Number(attr('x')) - start + left));
      image.setAttribute(
        'y',
        String(
          Number(attr('y')) +
            (Number.isFinite(offset) ? offset : size * 0.35) +
            top,
        ),
      );
      image.setAttribute('width', String(width));
      image.setAttribute('height', String(height));
      for (const name of ['transform', 'clip-path', 'opacity']) {
        const value = attr(name);
        if (value) image.setAttribute(name, value);
      }
      label.replaceWith(image);
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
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
    const settings = { ...options, background };
    let root = createDiagramSvg(plan, settings, format === 'svg');
    if (format !== 'svg' && (await prepareRasterFonts(root))) {
      // The final layout is measured with loaded faces and explicit line positions.
      root = createDiagramSvg(plan, settings, true);
      paintRasterFonts(root, scale);
    }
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
