import type { Bounds } from '@koxora/editor-core';

const pointsPerMillimeter = 72 / 25.4;
const pointsPerCanvasUnit = 72 / 96;
const maxRasterDimension = 8_192;
const maxRasterPixels = 16_777_216;
const rasterPixelsPerPoint = 3;

const isoPaper = (widthMm: number, heightMm: number) =>
  [widthMm * pointsPerMillimeter, heightMm * pointsPerMillimeter] as const;

/** Portrait paper dimensions in points. */
export const paperSizes = {
  a0: isoPaper(841, 1189),
  a1: isoPaper(594, 841),
  a2: isoPaper(420, 594),
  a3: isoPaper(297, 420),
  a4: isoPaper(210, 297),
  a5: isoPaper(148, 210),
  a6: isoPaper(105, 148),
  b4: isoPaper(250, 353),
  b5: isoPaper(176, 250),
  letter: [612, 792],
  legal: [612, 1008],
  tabloid: [792, 1224],
} as const;

export type PaperFormat = keyof typeof paperSizes;

export const maxPrintPages = 32;

export interface PrintSettings {
  paper: PaperFormat;
  orientation: 'portrait' | 'landscape';
  marginMm: number;
  scale: 'fit' | 'actual';
  coordinates: boolean;
}

export interface PrintSelection extends PrintSettings {
  scope: 'page' | 'document' | 'selection';
  selectedPageIds?: readonly string[];
}

export const defaultPrintSettings: Readonly<PrintSettings> = {
  paper: 'a4',
  orientation: 'portrait',
  marginMm: 12,
  scale: 'fit',
  coordinates: false,
};

export const defaultPrintSelection: Readonly<PrintSelection> = {
  ...defaultPrintSettings,
  scope: 'page',
};

export function selectPrintPages<T extends { id: string }>(
  pages: readonly T[],
  activePageId: string,
  { scope, selectedPageIds }: Pick<PrintSelection, 'scope' | 'selectedPageIds'>,
): readonly T[] {
  if (scope === 'document') return pages;
  if (scope === 'page') return pages.filter(({ id }) => id === activePageId);
  const selected = new Set(selectedPageIds);
  return pages.filter(({ id }) => selected.has(id));
}

export interface PrintLayout {
  paper: { width: number; height: number };
  frame: Bounds;
  artwork: (Bounds & { scale: number }) | null;
  clipped: boolean;
}

export function layoutPrintPage(
  bounds: Bounds | null,
  selection: PrintSettings,
): PrintLayout {
  if (
    !Object.hasOwn(paperSizes, selection.paper) ||
    !Number.isInteger(selection.marginMm) ||
    selection.marginMm < 0 ||
    selection.marginMm > 40
  )
    throw new RangeError('Invalid print settings');
  const [short, long] = paperSizes[selection.paper];
  const landscape = selection.orientation === 'landscape';
  const paper = {
    width: landscape ? long : short,
    height: landscape ? short : long,
  };
  const margin = selection.marginMm * pointsPerMillimeter;
  const frame = {
    x: margin,
    y: margin,
    width: paper.width - 2 * margin,
    height: paper.height - 2 * margin,
  };
  if (!bounds) return { paper, frame, artwork: null, clipped: false };

  if (
    ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  )
    throw new RangeError('Invalid diagram bounds');

  const fit = Math.min(
    frame.width / bounds.width,
    frame.height / bounds.height,
  );
  const scale = selection.scale === 'actual' ? pointsPerCanvasUnit : fit;
  const width = bounds.width * scale;
  const height = bounds.height * scale;
  return {
    paper,
    frame,
    artwork: {
      x: (paper.width - width) / 2,
      y: (paper.height - height) / 2,
      width,
      height,
      scale,
    },
    clipped: selection.scale === 'actual' && scale - fit > 1e-10,
  };
}

export function printLinkBounds(
  bounds: Bounds,
  diagramBounds: Bounds,
  { artwork, frame }: PrintLayout,
): Bounds | null {
  if (!artwork) return null;
  const x = artwork.x + (bounds.x - diagramBounds.x) * artwork.scale;
  const y = artwork.y + (bounds.y - diagramBounds.y) * artwork.scale;
  const left = Math.max(frame.x, x);
  const top = Math.max(frame.y, y);
  const right = Math.min(
    frame.x + frame.width,
    x + bounds.width * artwork.scale,
  );
  const bottom = Math.min(
    frame.y + frame.height,
    y + bounds.height * artwork.scale,
  );
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : null;
}

export function printRasterSize(width: number, height: number) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new RangeError('Invalid raster dimensions');
  const density = Math.min(
    rasterPixelsPerPoint,
    maxRasterDimension / width,
    maxRasterDimension / height,
    Math.sqrt(maxRasterPixels / width / height),
  );
  return {
    width: Math.max(1, Math.floor(width * density)),
    height: Math.max(1, Math.floor(height * density)),
  };
}
