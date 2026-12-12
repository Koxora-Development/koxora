import { describe, expect, it } from 'vitest';
import {
  defaultPrintSelection,
  layoutPrintPage,
  paperSizes,
  printLinkBounds,
  printRasterSize,
  selectPrintPages,
} from './print-layout';

const mm = 72 / 25.4;

describe('print page selection', () => {
  const pages = [{ id: 'first' }, { id: 'middle' }, { id: 'last' }];

  it('resolves the active page and the whole document', () => {
    expect(selectPrintPages(pages, 'middle', { scope: 'page' })).toEqual([
      pages[1],
    ]);
    expect(selectPrintPages(pages, 'middle', { scope: 'document' })).toBe(
      pages,
    );
  });

  it('preserves document order and only includes existing selected pages once', () => {
    expect(
      selectPrintPages(pages, 'middle', {
        scope: 'selection',
        selectedPageIds: ['last', 'last', 'unavailable', 'first'],
      }),
    ).toEqual([pages[0], pages[2]]);
    expect(selectPrintPages(pages, 'middle', { scope: 'selection' })).toEqual(
      [],
    );
  });
});

describe('print layout', () => {
  it('uses physical ISO dimensions and rotates the paper before applying margins', () => {
    const layout = layoutPrintPage(null, {
      ...defaultPrintSelection,
      paper: 'a3',
      orientation: 'landscape',
      marginMm: 15,
    });

    expect(layout.paper.width).toBeCloseTo(420 * mm);
    expect(layout.paper.height).toBeCloseTo(297 * mm);
    expect(layout.frame.width).toBeCloseTo(390 * mm);
    expect(layout.frame.height).toBeCloseTo(267 * mm);
    expect(layout.artwork).toBeNull();
    expect(layout.clipped).toBe(false);
    expect(paperSizes.letter).toEqual([612, 792]);
    expect(paperSizes.tabloid).toEqual([792, 1224]);
  });

  it('centers a fitted diagram and preserves its proportions', () => {
    const layout = layoutPrintPage(
      { x: -40, y: 80, width: 400, height: 200 },
      defaultPrintSelection,
    );
    const art = layout.artwork!;

    expect(art.x).toBeCloseTo(layout.frame.x);
    expect(art.width).toBeCloseTo(layout.frame.width);
    expect(art.height).toBeCloseTo(art.width / 2);
    expect(art.y + art.height / 2).toBeCloseTo(layout.paper.height / 2);
    expect(layout.clipped).toBe(false);
  });

  it('preserves actual scale and clips both content and its hit regions to the margins', () => {
    const diagram = { x: -140, y: -280, width: 800, height: 600 };
    const layout = layoutPrintPage(diagram, {
      ...defaultPrintSelection,
      paper: 'a6',
      scale: 'actual',
    });
    const art = layout.artwork!;

    expect(art.scale).toBe(0.75);
    expect(art.width).toBe(600);
    expect(art.y + art.height / 2).toBeCloseTo(layout.paper.height / 2);
    expect(layout.clipped).toBe(true);

    expect(
      printLinkBounds({ ...diagram, width: 4, height: 4 }, diagram, layout),
    ).toBeNull();
    const visibleLink = printLinkBounds(diagram, diagram, layout)!;
    expect(visibleLink.x).toBeCloseTo(layout.frame.x);
    expect(visibleLink.y).toBeCloseTo(layout.frame.y);
    expect(visibleLink.width).toBeCloseTo(layout.frame.width);
    expect(visibleLink.height).toBeCloseTo(layout.frame.height);
  });

  it('keeps A6 usable at the largest margin and rejects invalid settings', () => {
    const a6 = { ...defaultPrintSelection, paper: 'a6' } as const;
    expect(
      layoutPrintPage(null, { ...a6, marginMm: 40 }).frame.width,
    ).toBeCloseTo(25 * mm);
    for (const marginMm of [-1, 41, Infinity, 4.5])
      expect(() => layoutPrintPage(null, { ...a6, marginMm })).toThrow(
        RangeError,
      );
  });

  it('limits raster fallback on a large sheet while preserving its proportions', () => {
    expect(printRasterSize(...paperSizes.letter)).toEqual({
      width: 1836,
      height: 2376,
    });
    const [width, height] = paperSizes.a0;
    const raster = printRasterSize(width, height);
    expect(raster.width).toBeLessThanOrEqual(8192);
    expect(raster.height).toBeLessThanOrEqual(8192);
    expect(raster.width * raster.height).toBeLessThanOrEqual(16_777_216);
    expect(raster.width / raster.height).toBeCloseTo(width / height, 3);
  });
});
