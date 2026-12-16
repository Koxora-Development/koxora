import type { ShapePaint, ShapePaintLayer } from './shapes';

type Vertex = readonly [number, number];
type Face = (u: number, v: number) => Vertex;

/** Project the visible planes at 30 degrees in the default proportions. */
function cabinet(width: number, height: number, frontWidth: number) {
  const rise = width / (height * Math.sqrt(3));
  const depth = 1 - frontWidth;
  const wallHeight = 1 - rise;
  const front: Face = (u, v) => [
    frontWidth * u,
    rise * (depth + frontWidth * u) + wallHeight * v,
  ];
  const side: Face = (u, v) => [
    frontWidth + depth * u,
    rise * (1 - depth * u) + wallHeight * v,
  ];
  const roof: Face = (u, v) => [
    frontWidth * u + depth * v,
    rise * (depth + frontWidth * u - depth * v),
  ];
  return {
    width,
    height,
    front,
    side,
    roof,
    outline: [
      front(0, 0),
      roof(0, 1),
      side(1, 0),
      side(1, 1),
      front(1, 1),
      front(0, 1),
    ],
  };
}

function panel(face: Face, left = 0, top = 0, right = 1, bottom = 1): Vertex[] {
  return [
    face(left, top),
    face(right, top),
    face(right, bottom),
    face(left, bottom),
  ];
}

function trace(
  vertices: readonly Vertex[],
  width: number,
  height: number,
  close: boolean,
): string {
  const points = vertices.map(
    ([x, y], index) => `${index ? 'L' : 'M'} ${x * width} ${y * height}`,
  );
  return points.join(' ') + (close ? ' Z' : '');
}

function painter(width: number, height: number) {
  return (vertices: readonly Vertex[], fill: string): ShapePaintLayer => ({
    d: trace(vertices, width, height, true),
    fill,
  });
}

function wireframe(
  outlines: readonly (readonly Vertex[])[],
  width: number,
  height: number,
  stroke: string,
): readonly ShapePaintLayer[] {
  return [
    {
      d: outlines
        .map((vertices) => trace(vertices, width, height, vertices.length > 2))
        .join(' '),
      fill: 'none',
      stroke,
    },
  ];
}

/** Blend resolved six-digit color values into deterministic SVG paints. */
function blend(base: string, light: string, amount: number): string {
  return (
    '#' +
    [1, 3, 5]
      .map((offset) => {
        const from = parseInt(base.slice(offset, offset + 2), 16);
        const to = parseInt(light.slice(offset, offset + 2), 16);
        return Math.round(from + (to - from) * amount)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

const light = '#e6f4ff';
const shadow = '#101b2c';

const server = cabinet(144, 224, 0.65);
const serverBays = [0.09, 0.29, 0.78];

const serverPaint: ShapePaint = {
  appearance: { fill: '#486a91', stroke: '#273653' },
  layers(width, height, { fill, stroke }) {
    const { front, side, roof } = server;
    const bays = serverBays.map((top) =>
      panel(front, 0.1, top, 0.9, top + 0.145),
    );
    if (fill.toLowerCase() === 'none')
      return wireframe(
        [
          [front(0, 0), front(1, 0)],
          [front(1, 0), side(1, 0)],
          [front(1, 0), front(1, 1)],
          ...bays,
          ...serverBays.map((top) => [
            front(0.18, top + 0.071),
            front(0.57, top + 0.071),
          ]),
        ],
        width,
        height,
        stroke,
      );
    const paint = painter(width, height);
    const bayColor = blend(fill, shadow, 0.58);
    const lidColor = blend(fill, light, 0.46);
    const sideColor = blend(fill, shadow, 0.34);
    const ventColor = blend(fill, light, 0.45);
    return [
      paint(panel(front), fill),
      paint(panel(side), sideColor),
      paint(panel(roof), lidColor),
      paint(panel(roof, 0.078, 0.06, 0.91, 0.28), blend(lidColor, light, 0.45)),
      paint(panel(side, 0.11, 0.11, 0.21, 0.91), blend(sideColor, light, 0.23)),
      ...bays.map((bay) => paint(bay, bayColor)),
      ...serverBays.flatMap((top, index) => [
        paint(panel(front, 0.18, top + 0.044, 0.57, top + 0.071), ventColor),
        paint(panel(front, 0.18, top + 0.09, 0.46, top + 0.111), ventColor),
        paint(
          panel(front, 0.704, top + 0.047, 0.81, top + 0.111),
          index === 1 ? '#ffc579' : '#74e1d7',
        ),
      ]),
    ];
  },
};

export const isometricServer = {
  width: server.width,
  height: server.height,
  outline: server.outline,
  label: [0.1, 0.568, 0.45, 0.112],
  paint: serverPaint,
} as const;

const rack = cabinet(176, 238, 0.708);
const shelfLevels = [0.319, 0.53, 0.741, 0.914];

const rackPaint: ShapePaint = {
  appearance: { fill: '#526978', stroke: '#283b4b' },
  layers(width, height, { fill, stroke }) {
    const { front, side, roof } = rack;
    const opening = panel(front, 0.102, 0.087, 0.908, 0.929);
    const shelves = shelfLevels.map((level) => [
      front(0.143, level),
      front(0.27, level - 0.124),
      front(0.882, level - 0.124),
      front(0.882, level),
    ]);
    if (fill.toLowerCase() === 'none')
      return wireframe(
        [
          [front(0, 0), front(1, 0)],
          [front(1, 0), side(1, 0)],
          [front(1, 0), front(1, 1)],
          opening,
          ...shelves,
        ],
        width,
        height,
        stroke,
      );
    const paint = painter(width, height);
    const recess = blend(fill, shadow, 0.82);
    const steel = blend(fill, light, 0.3);
    const shelf = blend(fill, shadow, 0.25);
    return [
      paint(panel(front), steel),
      paint(panel(side), fill),
      paint(panel(roof), blend(fill, light, 0.53)),
      paint(panel(roof, 0.095, 0.19, 0.925, 0.89), blend(fill, light, 0.32)),
      paint(panel(side, 0.81, 0.082, 0.89, 0.9), blend(fill, shadow, 0.27)),
      paint(opening, recess),
      paint(
        panel(front, 0.102, 0.087, 0.268, 0.929),
        blend(recess, fill, 0.43),
      ),
      ...shelves.flatMap((bounds, index) => [
        paint(bounds, shelf),
        paint(
          panel(
            front,
            0.143,
            shelfLevels[index],
            0.882,
            Math.min(shelfLevels[index] + 0.038, 0.95),
          ),
          steel,
        ),
      ]),
      paint(panel(front, 0.068, 0.08, 0.145, 0.924), blend(fill, light, 0.48)),
      paint(
        panel(front, 0.878, 0.084, 0.942, 0.935),
        blend(fill, shadow, 0.12),
      ),
      paint(panel(front, 0.177, 0.033, 0.382, 0.074), '#7dcfd0'),
    ];
  },
};

export const isometricRack = {
  width: rack.width,
  height: rack.height,
  outline: rack.outline,
  label: [0.724, 0.51, 0.224, 0.22],
  paint: rackPaint,
} as const;
