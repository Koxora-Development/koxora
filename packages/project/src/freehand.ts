import type { Json } from './types';

export const FREEHAND_KEY = 'org.koxora.freehand';
export const MAX_FREEHAND_POINTS = 8192;
export const PARTS_FEATURE = 'freehand-parts-v1';
export const PARTS_KEY = 'org.koxora.freehand-parts';
export const BRUSH_FEATURE = 'freehand-brushes-v1';
export const BRUSH_KEY = 'org.koxora.brush';
export type Brush = 'pressure' | 'tilt';
export type BrushProfile = { version: 1; brush: Brush; widths: number[] };

function object(value: Json | undefined) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

export function strokeCoordinates(
  value: Json | undefined,
): number[][] | undefined {
  const stroke = object(value);
  if (
    stroke.version === 1 &&
    Object.keys(stroke).every((key) => key === 'version' || key === 'points') &&
    Array.isArray(stroke.points) &&
    stroke.points.length > 0 &&
    stroke.points.length <= MAX_FREEHAND_POINTS &&
    stroke.points.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every((n) => typeof n === 'number' && n >= 0 && n <= 1),
    )
  )
    return stroke.points as number[][];
}

/** Only the visible width is portable. No input device identifiers or raw sensor streams. */
export function validBrush(
  value: Json | undefined,
  pointCount: number,
): value is BrushProfile {
  const profile = object(value);
  return (
    profile.version === 1 &&
    Object.keys(profile).every((key) =>
      ['version', 'brush', 'widths'].includes(key),
    ) &&
    (profile.brush === 'pressure' || profile.brush === 'tilt') &&
    Array.isArray(profile.widths) &&
    pointCount > 0 &&
    pointCount <= MAX_FREEHAND_POINTS &&
    profile.widths.length === pointCount &&
    profile.widths.every((n) => typeof n === 'number' && n >= 0.1 && n <= 1)
  );
}

/** Each index begins a disconnected subpath. The first point always starts one. */
export function validParts(
  value: Json | undefined,
  count: number,
): value is { version: 1; starts: number[] } {
  const parts = object(value);
  return (
    parts.version === 1 &&
    Object.keys(parts).length === 2 &&
    Array.isArray(parts.starts) &&
    parts.starts.length > 0 &&
    parts.starts.length < count &&
    parts.starts.every(
      (n, i, all) =>
        typeof n === 'number' &&
        Number.isSafeInteger(n) &&
        n > 0 &&
        n < count &&
        (i === 0 || n > (all[i - 1] as number)),
    )
  );
}
