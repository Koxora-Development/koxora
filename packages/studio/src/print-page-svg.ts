import type { Bounds } from '@koxora/editor-core';
import { createDiagramSvg, type DiagramExportPlan } from './diagram-export';
import { layoutPrintPage, type PrintSelection } from './print-layout';

const svgNamespace = 'http://www.w3.org/2000/svg';
const frameClipId = 'koxora-print-frame';

function svgElement<Tag extends keyof SVGElementTagNameMap>(
  tag: Tag,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[Tag] {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes))
    element.setAttribute(name, String(value));
  return element;
}

function ticks(min: number, max: number, spacing: number): number[] {
  const first = Math.ceil(min / spacing);
  const count = Math.min(100, Math.floor(max / spacing) - first + 1);
  const decimals = Math.max(0, -Math.floor(Math.log10(spacing)));
  return Array.from({ length: Math.max(0, count) }, (_, index) =>
    Number(((first + index) * spacing).toFixed(decimals)),
  );
}

function coordinateGrid(
  bounds: Bounds,
  frame: Bounds,
  artwork: Bounds & { scale: number },
): SVGGElement {
  const { scale } = artwork;
  const worldX = bounds.x + (frame.x - artwork.x) / scale;
  const worldY = bounds.y + (frame.y - artwork.y) / scale;
  const worldRight = worldX + frame.width / scale;
  const worldBottom = worldY + frame.height / scale;
  const labelSize = String(
    Math.floor(
      Math.max(
        Math.abs(worldX),
        Math.abs(worldY),
        Math.abs(worldRight),
        Math.abs(worldBottom),
      ),
    ),
  ).length;
  const minimumSpacing = Math.max(44, (labelSize + 2) * 5) / scale;
  const power = 10 ** Math.floor(Math.log10(minimumSpacing));
  const spacing =
    power *
    ([1, 2, 5].find((factor) => power * factor >= minimumSpacing) ?? 10);
  const right = frame.x + frame.width;
  const bottom = frame.y + frame.height;
  const grid = svgElement('g', {
    'aria-hidden': 'true',
    'data-print-coordinates': 'true',
  });
  const text = svgElement('g', {
    fill: '#475569',
    'font-family': 'sans-serif',
    'font-size': 8,
  });
  const lines: string[] = [];
  const axes: string[] = [];
  const label = (x: number, y: number, value: string) => {
    const element = svgElement('text', { x, y });
    element.textContent = value;
    text.append(element);
  };

  for (const value of ticks(worldX, worldRight, spacing)) {
    const x = frame.x + (value - worldX) * scale;
    (value === 0 ? axes : lines).push(`M${x} ${frame.y} V${bottom}`);
    if (x > frame.x + 22 && x < right - 22)
      label(x + 2, frame.y + 10, String(value));
  }
  for (const value of ticks(worldY, worldBottom, spacing)) {
    const y = frame.y + (value - worldY) * scale;
    (value === 0 ? axes : lines).push(`M${frame.x} ${y} H${right}`);
    if (y > frame.y + 18 && y < bottom - 10)
      label(frame.x + 3, y - 2, String(value));
  }
  label(right - 9, frame.y + 10, 'X');
  label(frame.x + 3, bottom - 3, 'Y');

  if (lines.length)
    grid.append(
      svgElement('path', {
        d: lines.join(' '),
        fill: 'none',
        stroke: '#cbd5e1',
        'stroke-width': 0.4,
      }),
    );
  if (axes.length)
    grid.append(
      svgElement('path', {
        d: axes.join(' '),
        fill: 'none',
        stroke: '#64748b',
        'stroke-width': 0.8,
      }),
    );
  grid.append(text);
  return grid;
}

export function createPrintPageSvg(
  plan: DiagramExportPlan | null,
  selection: PrintSelection,
  locale: string,
) {
  const layout = layoutPrintPage(plan?.bounds ?? null, selection);
  const { paper, frame, artwork } = layout;
  const root = svgElement('svg', {
    width: paper.width,
    height: paper.height,
    viewBox: `0 0 ${paper.width} ${paper.height}`,
    role: 'img',
  });
  root.append(
    svgElement('rect', {
      width: paper.width,
      height: paper.height,
      fill: '#ffffff',
    }),
  );
  if (!plan || !artwork) return { root, layout };

  const source = createDiagramSvg(
    plan,
    { background: 'transparent', locale },
    true,
  );
  const definitions = svgElement('defs', {});
  const clip = svgElement('clipPath', { id: frameClipId });
  clip.append(svgElement('rect', { ...frame }));
  definitions.append(clip);
  const clipped = svgElement('g', { 'clip-path': `url(#${frameClipId})` });
  if (selection.coordinates)
    clipped.append(coordinateGrid(plan.bounds, frame, artwork));

  const diagram = svgElement('g', {
    transform: `translate(${artwork.x} ${artwork.y}) scale(${artwork.scale}) translate(${-plan.bounds.x} ${-plan.bounds.y})`,
  });
  for (const child of [...source.children]) {
    if (child.localName === 'defs') definitions.append(...child.children);
    else if (child.localName === 'title') root.prepend(child);
    else diagram.append(child);
  }
  clipped.append(diagram);
  root.append(definitions, clipped);
  return { root, layout };
}
