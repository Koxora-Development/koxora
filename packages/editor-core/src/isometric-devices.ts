import type { ShapePaint, ShapePaintLayer } from './shapes';

type Vertex = readonly [number, number];
type Face = (u: number, v: number) => Vertex;

export interface IsometricDevice {
  width: number;
  height: number;
  outline: readonly Vertex[];
  label: readonly [number, number, number, number];
  paint: ShapePaint;
}

/** Use 30 degree axes by default, with shallower projection for low chassis. */
function cabinet(
  width: number,
  height: number,
  frontWidth: number,
  rise = width / (height * Math.sqrt(3)),
) {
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

export const isometricServer: IsometricDevice = {
  width: server.width,
  height: server.height,
  outline: server.outline,
  label: [0.1, 0.568, 0.45, 0.112],
  paint: serverPaint,
};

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

export const isometricRack: IsometricDevice = {
  width: rack.width,
  height: rack.height,
  outline: rack.outline,
  label: [0.724, 0.51, 0.224, 0.22],
  paint: rackPaint,
};

type DeviceGeometry = Pick<IsometricDevice, 'width' | 'height' | 'outline'>;
type Palette = ReturnType<typeof devicePalette>;
type Detail = readonly [
  vertices: readonly Vertex[],
  shade: keyof Palette,
  wireframe?: true,
];

function devicePalette(fill: string, accent: string) {
  return {
    front: fill,
    side: blend(fill, shadow, 0.35),
    top: blend(fill, light, 0.43),
    inset: blend(fill, shadow, 0.57),
    port: blend(fill, shadow, 0.83),
    trim: blend(fill, light, 0.62),
    shine: blend(fill, light, 0.79),
    accent,
  };
}

function device(
  geometry: DeviceGeometry,
  label: IsometricDevice['label'],
  fill: string,
  stroke: string,
  accent: string,
  details: readonly Detail[],
  seams: readonly (readonly Vertex[])[],
): IsometricDevice {
  return {
    width: geometry.width,
    height: geometry.height,
    outline: geometry.outline,
    label,
    paint: {
      appearance: { fill, stroke },
      layers(width, height, colors) {
        if (colors.fill.toLowerCase() === 'none')
          return wireframe(
            [
              ...seams,
              ...details
                .filter(([, , drawWireframe]) => drawWireframe)
                .map(([vertices]) => vertices),
            ],
            width,
            height,
            colors.stroke,
          );
        const paint = painter(width, height);
        const palette = devicePalette(colors.fill, accent);
        return details.map(([vertices, shade]) =>
          paint(vertices, palette[shade]),
        );
      },
    },
  };
}

function chassis(
  body: ReturnType<typeof cabinet>,
  label: IsometricDevice['label'],
  fill: string,
  stroke: string,
  accent: string,
  details: readonly Detail[],
): IsometricDevice {
  const { front, side, roof } = body;
  return device(
    body,
    label,
    fill,
    stroke,
    accent,
    [
      [panel(front), 'front'],
      [panel(side), 'side'],
      [panel(roof), 'top'],
      ...details,
    ],
    [
      [front(0, 0), front(1, 0)],
      [front(1, 0), side(1, 0)],
      [front(1, 0), front(1, 1)],
    ],
  );
}

const switchBody = cabinet(188, 116, 0.82, 0.54);
const switchFace = switchBody.front;
export const isometricSwitch = chassis(
  switchBody,
  [0.19, 0.36, 0.56, 0.23],
  '#386a79',
  '#1a3b4b',
  '#70e0ab',
  [
    [panel(switchBody.roof, 0.08, 0.14, 0.92, 0.34), 'trim'],
    [panel(switchFace, 0.055, 0.13, 0.95, 0.88), 'inset', true],
    ...[0.24, 0.57].flatMap((top) =>
      [0.1, 0.23, 0.36, 0.5, 0.63, 0.76].map((left): Detail => [
        panel(switchFace, left, top, left + 0.09, top + 0.22),
        'port',
        true,
      ]),
    ),
    [panel(switchFace, 0.875, 0.26, 0.92, 0.43), 'accent'],
    [panel(switchFace, 0.875, 0.59, 0.92, 0.76), 'accent'],
  ],
);

const routeArrow: readonly Vertex[] = [
  [0, 0.23],
  [0.63, 0.23],
  [0.63, 0],
  [1, 0.5],
  [0.63, 1],
  [0.63, 0.77],
  [0, 0.77],
];
const routerBody = cabinet(164, 112, 0.64, 0.55);
const routerFace = routerBody.front;
export const isometricRouter = chassis(
  routerBody,
  [0.11, 0.445, 0.48, 0.24],
  '#4c608e',
  '#293956',
  '#7ee5eb',
  [
    [panel(routerBody.roof, 0.1, 0.13, 0.9, 0.87), 'side'],
    [
      routeArrow.map(([x, y]) =>
        routerBody.roof(0.18 + 0.64 * x, 0.16 + 0.32 * y),
      ),
      'accent',
      true,
    ],
    [
      routeArrow.map(([x, y]) =>
        routerBody.roof(0.82 - 0.64 * x, 0.51 + 0.32 * y),
      ),
      'shine',
      true,
    ],
    ...[0.13, 0.3, 0.47].map((left): Detail => [
      panel(routerFace, left, 0.4, left + 0.12, 0.74),
      'port',
      true,
    ]),
    [panel(routerFace, 0.72, 0.34, 0.91, 0.8), 'accent'],
    [panel(routerFace, 0.755, 0.415, 0.875, 0.73), 'port', true],
  ],
);

const patchBody = cabinet(196, 122, 0.87, 0.53);
const patchFace = patchBody.front;
export const isometricPatchPanel = chassis(
  patchBody,
  [0.18, 0.38, 0.61, 0.22],
  '#687783',
  '#334453',
  '#bacdd6',
  [
    [panel(patchBody.roof, 0.065, 0.21, 0.945, 0.86), 'trim'],
    [panel(patchFace, 0, 0.02, 0.085, 0.97), 'trim', true],
    [panel(patchFace, 0.915, 0.02, 1, 0.97), 'trim', true],
    [panel(patchFace, 0.12, 0.16, 0.88, 0.36), 'shine', true],
    [panel(patchFace, 0.12, 0.45, 0.88, 0.84), 'inset', true],
    ...[0.14, 0.26, 0.38, 0.53, 0.65, 0.77].flatMap((left): Detail[] => [
      [panel(patchFace, left, 0.48, left + 0.085, 0.8), 'port', true],
      [panel(patchFace, left + 0.015, 0.72, left + 0.07, 0.83), 'accent'],
    ]),
    [panel(patchFace, 0.025, 0.4, 0.06, 0.57), 'port'],
    [panel(patchFace, 0.94, 0.4, 0.975, 0.57), 'port'],
  ],
);

const firewallBody = cabinet(176, 112, 0.69, 0.57);
const firewallFace = firewallBody.front;
const firewallLid = firewallBody.roof;
export const isometricFirewall = chassis(
  firewallBody,
  [0.08, 0.39, 0.49, 0.22],
  '#9c5847',
  '#552c38',
  '#ffce80',
  [
    [panel(firewallFace, 0.09, 0.28, 0.91, 0.76), 'inset', true],
    [panel(firewallFace, 0.15, 0.38, 0.28, 0.66), 'port', true],
    [panel(firewallFace, 0.34, 0.38, 0.47, 0.66), 'port', true],
    [panel(firewallFace, 0.74, 0.41, 0.85, 0.64), 'accent'],
    [
      [
        firewallLid(0.26, 0.25),
        firewallLid(0.74, 0.25),
        firewallLid(0.72, 0.58),
        firewallLid(0.5, 0.9),
        firewallLid(0.28, 0.58),
      ],
      'inset',
      true,
    ],
    [
      [
        firewallLid(0.32, 0.32),
        firewallLid(0.68, 0.32),
        firewallLid(0.66, 0.55),
        firewallLid(0.5, 0.79),
        firewallLid(0.34, 0.55),
      ],
      'accent',
    ],
    [
      [
        firewallLid(0.39, 0.48),
        firewallLid(0.46, 0.57),
        firewallLid(0.6, 0.4),
        firewallLid(0.63, 0.47),
        firewallLid(0.46, 0.67),
        firewallLid(0.36, 0.55),
      ],
      'inset',
    ],
  ],
);

const nasBody = cabinet(152, 174, 0.67);
const nasFace = nasBody.front;
export const isometricNas = chassis(
  nasBody,
  [0.09, 0.42, 0.47, 0.2],
  '#566d85',
  '#29384e',
  '#84f0d7',
  [
    [panel(nasBody.roof, 0.09, 0.15, 0.92, 0.72), 'trim'],
    [panel(nasBody.side, 0.33, 0.17, 0.76, 0.79), 'inset', true],
    [panel(nasFace, 0.075, 0.11, 0.925, 0.93), 'port', true],
    ...[0.135, 0.39, 0.645].flatMap((left): Detail[] => [
      [panel(nasFace, left, 0.2, left + 0.218, 0.87), 'side', true],
      [panel(nasFace, left + 0.018, 0.23, left + 0.2, 0.27), 'trim'],
      [panel(nasFace, left + 0.035, 0.63, left + 0.183, 0.74), 'inset'],
      [panel(nasFace, left + 0.056, 0.78, left + 0.162, 0.818), 'accent'],
    ]),
    ...[0.24, 0.38, 0.52, 0.66].map((top): Detail => [
      panel(nasBody.side, 0.38, top, 0.71, top + 0.045),
      'side',
    ]),
  ],
);

const arrayBody = cabinet(184, 144, 0.76, 0.55);
const arrayFace = arrayBody.front;
export const isometricStorageArray = chassis(
  arrayBody,
  [0.15, 0.35, 0.62, 0.22],
  '#526781',
  '#27344b',
  '#a6e5f0',
  [
    [panel(arrayBody.roof, 0.065, 0.12, 0.95, 0.86), 'trim'],
    [panel(arrayFace, 0.055, 0.1, 0.95, 0.9), 'port', true],
    ...[0.18, 0.53].flatMap((top) =>
      [0.1, 0.37, 0.64].flatMap((left): Detail[] => [
        [panel(arrayFace, left, top, left + 0.24, top + 0.29), 'front', true],
        [
          panel(arrayFace, left + 0.026, top + 0.085, left + 0.163, top + 0.18),
          'inset',
        ],
        [
          panel(
            arrayFace,
            left + 0.176,
            top + 0.077,
            left + 0.218,
            top + 0.197,
          ),
          'accent',
        ],
      ]),
    ),
  ],
);

const upsBody = cabinet(124, 190, 0.67);
const upsFace = upsBody.front;
export const isometricUps = chassis(
  upsBody,
  [0.08, 0.42, 0.5, 0.17],
  '#555767',
  '#282b3c',
  '#ffcf80',
  [
    [panel(upsBody.roof, 0.08, 0.09, 0.94, 0.48), 'trim'],
    [panel(upsFace, 0.11, 0.11, 0.89, 0.43), 'port', true],
    [panel(upsFace, 0.2, 0.17, 0.8, 0.32), 'accent', true],
    [panel(upsFace, 0.26, 0.209, 0.58, 0.28), 'inset'],
    [panel(upsFace, 0.54, 0.36, 0.63, 0.4), 'trim'],
    [panel(upsFace, 0.72, 0.36, 0.81, 0.4), 'trim'],
    [panel(upsFace, 0.105, 0.54, 0.895, 0.92), 'side', true],
    ...[0.58, 0.66, 0.74, 0.82].map((top): Detail => [
      panel(upsFace, 0.16, top, 0.84, top + 0.042),
      'port',
      true,
    ]),
  ],
);

function ovalArc(
  center: Vertex,
  radii: Vertex,
  from: number,
  to: number,
  segments: number,
): Vertex[] {
  return Array.from({ length: segments + 1 }, (_, index) => {
    const angle = from + (to - from) * (index / segments);
    return [
      center[0] + Math.cos(angle) * radii[0],
      center[1] + Math.sin(angle) * radii[1],
    ];
  });
}

const accessPointTop = ovalArc(
  [0.5, 0.39],
  [0.5, 0.39],
  Math.PI,
  2 * Math.PI,
  20,
);
const accessPointRim = ovalArc([0.5, 0.39], [0.5, 0.39], 0, Math.PI, 20);
const accessPointBase = ovalArc([0.5, 0.61], [0.5, 0.39], 0, Math.PI, 20);
const signalCenter: Vertex = [0.5, 0.51];
function radioBand(radius: number): Vertex[] {
  const start = 1.15 * Math.PI;
  const end = 1.85 * Math.PI;
  const inside = radius - 0.05;
  return [
    ...ovalArc(signalCenter, [radius, 0.78 * radius], start, end, 12),
    ...ovalArc(signalCenter, [inside, 0.78 * inside], end, start, 12),
  ];
}
export const isometricAccessPoint = device(
  {
    width: 158,
    height: 122,
    outline: [...accessPointTop, ...accessPointBase],
  },
  [0.16, 0.38, 0.68, 0.25],
  '#689797',
  '#2d555b',
  '#93f3d9',
  [
    [[...accessPointBase, ...accessPointRim.slice().reverse()], 'side'],
    [[...accessPointTop, ...accessPointRim.slice(1, -1)], 'trim'],
    [ovalArc([0.5, 0.38], [0.42, 0.295], 0, 2 * Math.PI, 30), 'top'],
    [radioBand(0.315), 'inset', true],
    [radioBand(0.205), 'inset', true],
    [ovalArc(signalCenter, [0.038, 0.03], 0, 2 * Math.PI, 12), 'inset', true],
    [
      [
        [0.426, 0.859],
        [0.574, 0.859],
        [0.567, 0.896],
        [0.433, 0.896],
      ],
      'accent',
    ],
  ],
  accessPointRim
    .slice(1)
    .map((vertex, index) => [accessPointRim[index], vertex]),
);

const monitorScreen: Face = (u, v) => [0.71 * u, 0.18 - 0.14 * u + 0.58 * v];
const monitorBack: Face = (u, v) => {
  const [x, y] = monitorScreen(u, v);
  return [x + 0.075, y - 0.04];
};
const monitorFoot: Face = (u, v) => [
  0.237 + 0.628 * u + 0.135 * v,
  0.855 - 0.148 * u + 0.103 * v,
];
const monitorFootBottom: Face = (u, v) => {
  const [x, y] = monitorFoot(u, v);
  return [x, y + 0.042];
};
const monitorStemTop = [
  monitorScreen(0.57, 1),
  monitorScreen(0.77, 1),
] as const;
const monitorStemRear = [monitorFoot(0.27, 0), monitorFoot(0.52, 0)] as const;
const monitorStemFront = [
  monitorFoot(0.27, 0.36),
  monitorFoot(0.52, 0.36),
] as const;
export const isometricMonitor = device(
  {
    width: 184,
    height: 156,
    outline: [
      monitorScreen(0, 0),
      monitorBack(0, 0),
      monitorBack(1, 0),
      monitorBack(1, 1),
      monitorScreen(1, 1),
      monitorStemTop[1],
      monitorStemRear[1],
      monitorFoot(1, 0),
      monitorFoot(1, 1),
      monitorFootBottom(1, 1),
      monitorFootBottom(0, 1),
      monitorFootBottom(0, 0),
      monitorFoot(0, 0),
      monitorStemRear[0],
      monitorStemTop[0],
      monitorScreen(0, 1),
    ],
  },
  [0.105, 0.27, 0.49, 0.23],
  '#48778d',
  '#263950',
  '#8ee5df',
  [
    [
      [
        monitorFoot(1, 1),
        monitorFoot(0, 1),
        monitorFoot(0, 0),
        monitorFootBottom(0, 0),
        monitorFootBottom(0, 1),
        monitorFootBottom(1, 1),
      ],
      'front',
    ],
    [panel(monitorFoot), 'top'],
    [[...monitorStemTop, monitorStemFront[1], monitorStemFront[0]], 'side'],
    [
      [
        monitorScreen(0, 0),
        monitorScreen(1, 0),
        monitorBack(1, 0),
        monitorBack(0, 0),
      ],
      'top',
    ],
    [
      [
        monitorScreen(1, 0),
        monitorBack(1, 0),
        monitorBack(1, 1),
        monitorScreen(1, 1),
      ],
      'side',
    ],
    [panel(monitorScreen), 'front'],
    [panel(monitorScreen, 0.055, 0.075, 0.945, 0.865), 'port', true],
    [panel(monitorScreen, 0.087, 0.113, 0.913, 0.826), 'inset'],
    [
      [
        monitorScreen(0.09, 0.115),
        monitorScreen(0.58, 0.115),
        monitorScreen(0.09, 0.64),
      ],
      'front',
    ],
    [panel(monitorScreen, 0.855, 0.918, 0.926, 0.964), 'accent'],
  ],
  [
    [monitorScreen(0, 0), monitorScreen(1, 0)],
    [monitorScreen(1, 0), monitorScreen(1, 1)],
    [monitorStemTop[0], monitorStemTop[1]],
    [monitorStemFront[0], monitorStemFront[1]],
    [monitorFoot(0, 0), monitorFoot(0, 1)],
    [monitorFoot(0, 1), monitorFoot(1, 1)],
    [monitorFoot(0, 1), monitorFootBottom(0, 1)],
  ],
);

const laptopScreen: Face = (u, v) => [
  0.69 * u + 0.1 * v,
  0.18 - 0.18 * u + 0.54 * v,
];
const laptopDeck: Face = (u, v) => [
  0.1 + 0.69 * u + 0.21 * v,
  0.72 - 0.18 * u + 0.24 * v,
];
const laptopDeckBottom: Face = (u, v) => {
  const [x, y] = laptopDeck(u, v);
  return [x, y + 0.04];
};
export const isometricLaptop = device(
  {
    width: 180,
    height: 148,
    outline: [
      laptopScreen(0, 0),
      laptopScreen(1, 0),
      laptopDeck(1, 0),
      laptopDeck(1, 1),
      laptopDeckBottom(1, 1),
      laptopDeckBottom(0, 1),
      laptopDeckBottom(0, 0),
    ],
  },
  [0.13, 0.242, 0.48, 0.22],
  '#6373a2',
  '#323a57',
  '#bed5fa',
  [
    [panel(laptopScreen), 'side'],
    [panel(laptopScreen, 0.065, 0.076, 0.935, 0.88), 'port', true],
    [panel(laptopScreen, 0.102, 0.121, 0.9, 0.829), 'inset'],
    [
      [
        laptopScreen(0.102, 0.121),
        laptopScreen(0.74, 0.121),
        laptopScreen(0.102, 0.53),
      ],
      'front',
    ],
    [panel(laptopScreen, 0.453, 0.921, 0.546, 0.956), 'accent'],
    [
      [
        laptopDeck(0, 0),
        laptopDeck(0, 1),
        laptopDeckBottom(0, 1),
        laptopDeckBottom(0, 0),
      ],
      'side',
    ],
    [
      [
        laptopDeck(0, 1),
        laptopDeck(1, 1),
        laptopDeckBottom(1, 1),
        laptopDeckBottom(0, 1),
      ],
      'front',
    ],
    [panel(laptopDeck), 'top'],
    [panel(laptopDeck, 0.07, 0.12, 0.92, 0.59), 'port', true],
    ...[0.19, 0.33, 0.47].flatMap((top) =>
      [0.1, 0.236, 0.372, 0.508, 0.644, 0.78].map((left): Detail => [
        panel(laptopDeck, left, top, left + 0.114, top + 0.075),
        'trim',
      ]),
    ),
    [panel(laptopDeck, 0.359, 0.68, 0.65, 0.9), 'side', true],
    [panel(laptopDeck, 0.377, 0.72, 0.633, 0.86), 'trim'],
  ],
  [
    [laptopDeck(0, 0), laptopDeck(1, 0)],
    [laptopDeck(0, 0), laptopDeck(0, 1)],
    [laptopDeck(0, 1), laptopDeck(1, 1)],
    [laptopDeck(0, 1), laptopDeckBottom(0, 1)],
  ],
);

const modem = cabinet(158, 108, 0.7, 0.58);
export const isometricModem = chassis(
  modem,
  [0.14, 0.4, 0.46, 0.22],
  '#43597c',
  '#25324d',
  '#75f3c6',
  [
    [panel(modem.front, 0.07, 0.22, 0.93, 0.8), 'inset', true],
    ...[0.15, 0.28, 0.41, 0.54, 0.67].map((x): Detail => [
      panel(modem.front, x, 0.4, x + 0.055, 0.62),
      'accent',
      true,
    ]),
    ...[0.2, 0.34, 0.48, 0.62, 0.76].map((x): Detail => [
      panel(modem.roof, x, 0.18, x + 0.045, 0.8),
      'side',
      true,
    ]),
    [panel(modem.side, 0.3, 0.28, 0.7, 0.74), 'port', true],
  ],
);

const converter = cabinet(140, 106, 0.55, 0.55);
export const isometricMediaConverter = chassis(
  converter,
  [0.1, 0.4, 0.4, 0.23],
  '#247879',
  '#183b4e',
  '#ffca78',
  [
    [panel(converter.front, 0.1, 0.22, 0.46, 0.78), 'port', true],
    [panel(converter.front, 0.14, 0.3, 0.42, 0.44), 'accent'],
    ...[0.59, 0.77].map((x): Detail => [
      panel(converter.front, x, 0.27, x + 0.13, 0.73),
      'inset',
      true,
    ]),
    ...[0.24, 0.47, 0.7].map((x): Detail => [
      panel(converter.side, x, 0.19, x + 0.07, 0.81),
      'side',
      true,
    ]),
    ...[0.38, 0.67].map((x): Detail => [
      [
        converter.roof(x - 0.1, 0.18),
        converter.roof(x + 0.09, 0.5),
        converter.roof(x - 0.1, 0.82),
        converter.roof(x - 0.2, 0.82),
        converter.roof(x - 0.01, 0.5),
        converter.roof(x - 0.2, 0.18),
      ],
      'shine',
      true,
    ]),
  ],
);

const blades = cabinet(206, 184, 0.72, 0.48);
export const isometricBladeChassis = chassis(
  blades,
  [0.09, 0.39, 0.5, 0.21],
  '#52677d',
  '#27344d',
  '#78dbfc',
  [
    [panel(blades.front, 0.045, 0.08, 0.955, 0.92), 'port', true],
    ...Array.from({ length: 6 }, (_, i) => {
      const x = 0.074 + i * 0.145;
      return [
        [panel(blades.front, x, 0.12, x + 0.125, 0.88), 'trim', true],
        [panel(blades.front, x + 0.02, 0.17, x + 0.105, 0.59), 'side'],
        [panel(blades.front, x + 0.02, 0.67, x + 0.105, 0.823), 'inset', true],
        [panel(blades.front, x + 0.034, 0.71, x + 0.09, 0.762), 'accent'],
      ] as Detail[];
    }).flat(),
    ...[0.25, 0.4, 0.55, 0.7].map((v): Detail => [
      panel(blades.side, 0.18, v, 0.83, v + 0.055),
      'inset',
      true,
    ]),
  ],
);
