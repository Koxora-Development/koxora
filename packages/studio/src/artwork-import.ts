import {
  checkImageSize,
  MAX_IMAGE_BYTES,
  MAX_VECTOR_BYTES,
  ProjectError,
  readArtwork,
  VECTOR_MEDIA_TYPE,
  type VectorPart,
} from '@koxora/project';

function invalid(): never {
  throw new ProjectError('invalid', 'artwork');
}

/** Bound decoder work from the file header before creating a browser bitmap. */
export function rasterType(bytes: Uint8Array): string {
  if (bytes.length > MAX_IMAGE_BYTES)
    throw new ProjectError('tooLarge', 'artwork');
  if (bytes.length < 12) return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) === 0x89504e47) {
    readArtwork('image/png', bytes);
    return 'image/png';
  }
  if (view.getUint16(0) === 0xffd8) {
    for (let at = 2; at + 9 <= bytes.length;) {
      if (bytes[at++] !== 0xff) return invalid();
      while (bytes[at] === 0xff) at++;
      const marker = bytes[at++];
      if (at + 7 > bytes.length || marker === 0xda || marker === 0xd9)
        return invalid();
      const length = view.getUint16(at);
      if (length < 2 || at + length > bytes.length) return invalid();
      if (marker >= 0xc0 && marker <= 0xc3) {
        if (length < 8) return invalid();
        checkImageSize(view.getUint16(at + 5), view.getUint16(at + 3));
        return 'image/jpeg';
      }
      at += length;
    }
  }
  if (
    view.getUint32(0) === 0x52494646 &&
    view.getUint32(4, true) + 8 === bytes.length &&
    view.getUint32(8) === 0x57454250
  ) {
    for (let at = 12; at + 8 <= bytes.length;) {
      const type = view.getUint32(at);
      const length = view.getUint32(at + 4, true);
      at += 8;
      if (at + length > bytes.length) return invalid();
      if (type === 0x56503858) {
        // VP8X
        if (length !== 10 || bytes[at] & 2) return invalid();
        checkImageSize(
          (view.getUint32(at + 3, true) >>> 8) + 1,
          (view.getUint32(at + 6, true) >>> 8) + 1,
        );
      } else if (type === 0x5650384c && length >= 5) {
        // VP8L
        if (bytes[at] !== 0x2f) return invalid();
        const size = view.getUint32(at + 1, true);
        checkImageSize((size & 16383) + 1, ((size >>> 14) & 16383) + 1);
        return 'image/webp';
      } else if (type === 0x56503820 && length >= 10) {
        // VP8
        if (view.getUint32(at + 2) % 0x1000000 !== 0x9d012a) return invalid();
        checkImageSize(
          view.getUint16(at + 6, true) & 16383,
          view.getUint16(at + 8, true) & 16383,
        );
        return 'image/webp';
      } else if (type === 0x414e494d || type === 0x414e4d46) return invalid();
      at += length + (length & 1);
    }
  }
  return invalid();
}

async function importRaster(source: Uint8Array<ArrayBuffer>) {
  const blob = new Blob([source], { type: rasterType(source) });
  const image = await createImageBitmap(blob).catch(invalid);
  try {
    checkImageSize(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) return invalid();
    context.drawImage(image, 0, 0);
    // Re-encode just the decoded pixels. EXIF data, embedded files and original
    // file names never become part of a portable project.
    const normalized = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!normalized) return invalid();
    if (normalized.size > MAX_IMAGE_BYTES)
      throw new ProjectError('tooLarge', 'artwork');
    return {
      bytes: new Uint8Array(await normalized.arrayBuffer()),
      mediaType: 'image/png',
    };
  } finally {
    image.close();
  }
}

const paint = new Set([
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'fill-opacity',
  'stroke-opacity',
  'fill-rule',
  'opacity',
]);

function parseColor(context: CanvasRenderingContext2D, color: string) {
  if (color === 'none') return color;
  if (color === 'currentColor') return '#000000';
  if (!/^(?:[a-z]+|#[\da-f]{3,8}|rgba?\([\d.,% /+-]{1,80}\))$/i.test(color))
    return invalid();
  // Invalid colors leave fillStyle unchanged. Use two different sentinels.
  context.fillStyle = '#010203';
  context.fillStyle = color;
  const result = context.fillStyle;
  context.fillStyle = '#030201';
  context.fillStyle = color;
  if (result !== context.fillStyle) return invalid();
  return result;
}

/** Never attach the parsed document. Convert a closed static subset into
 * drawing data and re-check that data with the project reader. */
export function importVector(bytes: Uint8Array) {
  if (bytes.length > MAX_VECTOR_BYTES)
    throw new ProjectError('tooLarge', 'artwork');
  const xml = new TextDecoder('utf-8', { fatal: true })
    .decode(bytes)
    .replace(/^\s*<\?xml\s[^?]*\?>/, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  // Refuse DTDs, processing instructions, active or fetching elements and
  // references before the XML parser ever sees the input.
  if (
    /<(?!\/?(?:svg|g|path|circle|rect|ellipse|line|polygon|polyline|title|desc)(?:\s|\/?>))/.test(
      xml,
    ) ||
    /\b(?:href|src|style|on\w+)\s*=|url\s*\(/i.test(xml)
  )
    return invalid();
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.tagName !== 'svg' || doc.querySelector('parsererror'))
    return invalid();
  const box = root.getAttribute('viewBox');
  const dimension = (key: string) =>
    Number(root.getAttribute(key)?.trim().replace(/px$/, ''));
  const viewBox = box
    ? box
        .trim()
        .split(/[,\s]+/)
        .map(Number)
    : [0, 0, dimension('width'), dimension('height')];
  const colors = document.createElement('canvas').getContext('2d');
  if (!colors) return invalid();
  const parts: VectorPart[] = [];
  function visit(
    element: Element,
    inherited: Record<string, string>,
    matrix: DOMMatrix,
    depth: number,
  ) {
    if (depth > 12 || parts.length >= 256)
      throw new ProjectError('tooLarge', 'artwork');
    const tag = element.tagName;
    if (
      element.namespaceURI &&
      element.namespaceURI !== 'http://www.w3.org/2000/svg'
    )
      return invalid();
    if (tag === 'title' || tag === 'desc') return;
    const container = tag === 'g' || element === root;
    const attributes = { ...inherited };
    let transform = matrix;
    for (const attr of element.attributes) {
      const key = attr.name;
      const value = attr.value.trim();
      if (key === 'id' || key === 'role' || key.startsWith('aria-')) continue;
      if (
        element === root &&
        [
          'xmlns',
          'xmlns:xlink',
          'width',
          'height',
          'viewBox',
          'version',
        ].includes(key)
      )
        continue;
      if (key === 'transform') {
        if (
          !/^(?:(?:matrix|scale|translate|rotate|skewX|skewY)\([-+\deE.,\s]+\)[,\s]*)+$/.test(
            value,
          )
        )
          return invalid();
        const group = document.createElementNS(
          'http://www.w3.org/2000/svg',
          'g',
        );
        group.setAttribute('transform', value);
        const local = group.transform.baseVal.consolidate();
        if (!local) return invalid();
        transform = matrix.multiply(local.matrix);
      } else if (key === 'stroke' || key === 'fill') {
        attributes[key] = parseColor(colors!, value);
      } else if (key === 'opacity') {
        attributes.opacity = String(
          Number(value) * Number(inherited.opacity ?? 1),
        );
      } else {
        if (container && !paint.has(key)) return invalid();
        if (!/^[a-z][a-z-]*$/.test(key)) return invalid();
        attributes[key] = value;
      }
    }
    if (container) {
      for (const child of element.children)
        visit(child, attributes, transform, depth + 1);
    } else {
      if (element.children.length) return invalid();
      if (!transform.isIdentity)
        attributes.transform =
          'matrix(' +
          [
            transform.a,
            transform.b,
            transform.c,
            transform.d,
            transform.e,
            transform.f,
          ].join(' ') +
          ')';
      parts.push({ tag, attributes });
    }
  }
  visit(root, { fill: '#000000', stroke: 'none' }, new DOMMatrix(), 0);
  const data = new TextEncoder().encode(JSON.stringify({ viewBox, parts }));
  readArtwork(VECTOR_MEDIA_TYPE, data);
  return { mediaType: VECTOR_MEDIA_TYPE, bytes: data };
}

export async function normalizeArtwork(
  bytes: Uint8Array<ArrayBuffer>,
  vector: boolean,
) {
  return vector ? importVector(bytes) : importRaster(bytes);
}

export async function importArtwork(file: File, vector: boolean) {
  if (file.size > (vector ? MAX_VECTOR_BYTES : MAX_IMAGE_BYTES))
    throw new ProjectError('tooLarge', 'artwork');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return normalizeArtwork(bytes, vector);
}
