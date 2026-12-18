import type { ShapeDefinition, ShapePaintLayer } from './shapes';
import { iconContour, iconPortDirections, iconDashScale } from './icon-contour';
import { artwork } from './icon-catalog';

export const externalLibraries = Object.keys(
  artwork,
) as (keyof typeof artwork)[];
export type ExternalLibrary = keyof typeof artwork;
export type ExternalKind = `icon-${ExternalLibrary}-${string}`;
export const externalIconNames = new Map<string, ExternalLibrary>();
export const externalLibrary = {} as Record<ExternalLibrary, ExternalKind[]>;
const data = new Map<string, string>();
for (const library of externalLibraries) {
  const kinds: ExternalKind[] = [];
  for (const block of artwork[library]) {
    for (const [slug, value] of Object.entries(block)) {
      const kind = `icon-${library}-${slug}` as const;
      externalIconNames.set(kind, library);
      data.set(kind, value);
      kinds.push(kind);
    }
  }
  externalLibrary[library] = kinds;
}

export function externalIconSlug(kind: string, library: ExternalLibrary) {
  return kind.slice(library.length + 6);
}
interface Part {
  d: string;
  width?: number;
  fill?: boolean | string;
  stroke?: boolean | string;
  evenOdd?: boolean;
  dash?: number[];
  butt?: boolean;
  miter?: boolean;
}
// Scale only the reviewed, bundled path data. Project archives provide a kind,
// never markup, coordinates for the icon paths or a remote resource URL.
export function externalIconDefinitions(
  box: ShapeDefinition,
  scale: (path: string, w: number, h: number) => string,
) {
  function symbol(parts: Part[]): ShapeDefinition {
    const solid = !parts.some((p) => p.stroke === true && !p.fill);
    const color = '#2563eb';
    const rayBoundary = iconContour(parts);
    return {
      ...box,
      rayBoundary,
      portDirections: iconPortDirections(
        rayBoundary,
        parts.some((p) => p.dash),
      ),
      paint: {
        layersOnly: true,
        appearance: {
          fill: solid ? color : 'none',
          stroke: color,
          strokeWidth: 6,
        },
        layers: (width, height, style) => {
          const x = width / 24,
            y = height / 24;
          const ink =
            solid && style.fill !== 'none' ? style.fill : style.stroke;
          const layers: ShapePaintLayer[] = [];
          if (!solid && style.fill !== 'none')
            layers.push({ d: box.path(width, height, 0), fill: style.fill });
          for (const part of parts) {
            layers.push({
              ...(part.width
                ? { strokeWidth: (part.width * (style.strokeWidth ?? 6)) / 6 }
                : {}),
              d: scale(part.d, x, y),
              fill:
                part.fill === true
                  ? ink
                  : part.fill === 'white'
                    ? '#ffffff'
                    : part.fill === 'black'
                      ? '#000000'
                      : 'none',
              stroke:
                part.stroke === true
                  ? style.stroke
                  : part.stroke === 'white'
                    ? '#ffffff'
                    : 'none',
              ...(part.evenOdd ? { fillRule: 'evenodd' as const } : {}),
              ...(part.butt ? { linecap: 'butt' as const } : {}),
              ...(part.miter ? { linejoin: 'miter' as const } : {}),
              ...(part.dash
                ? {
                    dash: part.dash
                      .map((n) => n * iconDashScale(x, y))
                      .join(' '),
                  }
                : {}),
            });
          }
          return layers;
        },
      },
    };
  }
  // The catalog stores trusted drawing commands as text. Decode only icons
  // actually previewed or used by the current project.
  const definitions = {} as Record<ExternalKind, ShapeDefinition>;
  for (const [kind, serialized] of data) {
    Object.defineProperty(definitions, kind, {
      configurable: true,
      enumerable: true,
      get() {
        const value = symbol(JSON.parse(serialized) as Part[]);
        Object.defineProperty(definitions, kind, { value, enumerable: true });
        return value;
      },
    });
  }
  return definitions;
}
