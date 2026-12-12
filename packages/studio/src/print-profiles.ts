import {
  defaultPrintSettings,
  paperSizes,
  type PaperFormat,
  type PrintSettings,
} from './print-layout';

const storageKey = 'koxora.print-preset.v1';

export const builtInPrintPresets = {
  standard: defaultPrintSettings,
  largeDiagram: {
    ...defaultPrintSettings,
    paper: 'a3',
    orientation: 'landscape',
  },
  coordinateGrid: {
    ...defaultPrintSettings,
    orientation: 'landscape',
    scale: 'actual',
    coordinates: true,
  },
} as const satisfies Record<string, Readonly<PrintSettings>>;

export function readPersonalPrintPreset(): PrintSettings | null {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === null) return null;
    const value: unknown = JSON.parse(saved);
    if (typeof value !== 'object' || value === null) return null;
    const { paper, orientation, marginMm, scale, coordinates } =
      value as Record<string, unknown>;
    if (
      typeof paper !== 'string' ||
      !Object.hasOwn(paperSizes, paper) ||
      (orientation !== 'portrait' && orientation !== 'landscape') ||
      typeof marginMm !== 'number' ||
      !Number.isInteger(marginMm) ||
      marginMm < 0 ||
      marginMm > 40 ||
      (scale !== 'fit' && scale !== 'actual') ||
      typeof coordinates !== 'boolean'
    )
      return null;
    return {
      paper: paper as PaperFormat,
      orientation,
      marginMm,
      scale,
      coordinates,
    };
  } catch {
    return null;
  }
}

export function savePersonalPrintPreset({
  paper,
  orientation,
  marginMm,
  scale,
  coordinates,
}: PrintSettings): boolean {
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ paper, orientation, marginMm, scale, coordinates }),
    );
    return true;
  } catch {
    return false;
  }
}
