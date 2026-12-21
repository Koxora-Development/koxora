import type { EndpointMarker, LineStyle } from '@koxora/project';
import type { ShapeKind } from './shapes';
import type { Bounds } from './viewport';
export const nodeLimit = 250,
  edgeLimit = 500;
export class DiagramTextError extends Error {
  constructor(
    readonly code: 'syntax' | 'size' | 'unsupported',
    readonly line = 1,
  ) {
    super(code);
  }
}
export function invalid(line: number): never {
  throw new DiagramTextError('syntax', line);
}
export function unsupported(): never {
  throw new DiagramTextError('unsupported');
}
export function bounded(condition: boolean) {
  if (!condition) throw new DiagramTextError('size');
}

export type Topic = {
  sourceId?: string;
  title: string;
  fields: string[];
  methods: string[];
  depth?: number;
  entityRows?: [string, string][];
  kind?: ShapeKind;
  placement?: Bounds & { fill: string };
};
export type Link = {
  from: number;
  to: number;
  symbol: string;
  ends?: {
    sourceMarker: EndpointMarker;
    targetMarker: EndpointMarker;
    lineStyle: LineStyle;
  };
  label: string;
};
export type Graph = { topics: Topic[]; links: Link[]; horizontal: boolean };

export const dotMarkers: Record<EndpointMarker, string> = {
  none: 'none',
  arrow: 'normal',
  'open-arrow': 'vee',
  triangle: 'empty',
  diamond: 'odiamond',
  'filled-diamond': 'diamond',
  circle: 'odot',
  bar: 'tee',
};
