import {
  isNormalizedConnectionAnchor,
  type EndpointMarker,
  type Json,
} from '@koxora/project';
import { MAX_TEXT, type ShapeKind } from './shapes';
import { requireInput, withinBudget } from './drawio-source';

const kinds = new Map<string, ShapeKind>([
  ['rectangle', 'rectangle'],
  ['rect', 'rectangle'],
  ['rounded', 'rounded-rectangle'],
  ['text', 'text'],
  ['ellipse', 'ellipse'],
  ['doubleEllipse', 'ellipse'],
  ['rhombus', 'diamond'],
  ['triangle', 'triangle'],
  ['hexagon', 'hexagon'],
  ['parallelogram', 'parallelogram'],
  ['cylinder', 'database'],
  ['cylinder3', 'database'],
  ['database', 'database'],
  ['cloud', 'cloud'],
  ['document', 'document'],
  ['note', 'note'],
  ['process', 'predefined-process'],
  ['trapezoid', 'trapezoid'],
  ['pentagon', 'pentagon'],
  ['octagon', 'octagon'],
  ['step', 'chevron'],
  ['star', 'star-5'],
  ['cross', 'cross'],
  ['callout', 'speech-bubble'],
  ['swimlane', 'container'],
  ['group', 'rectangle'],
  ['arrow', 'block-arrow-right'],
  ['mxgraph.flowchart.database', 'database'],
  ['mxgraph.flowchart.document', 'document'],
  ['mxgraph.flowchart.data', 'parallelogram'],
  ['mxgraph.flowchart.decision', 'diamond'],
  ['mxgraph.flowchart.terminator', 'rounded-rectangle'],
]);
const markers = new Map<string, EndpointMarker>([
  ['none', 'none'],
  ['classic', 'arrow'],
  ['classicThin', 'arrow'],
  ['open', 'open-arrow'],
  ['openThin', 'open-arrow'],
  ['block', 'triangle'],
  ['blockThin', 'triangle'],
  ['diamond', 'filled-diamond'],
  ['diamondThin', 'filled-diamond'],
  ['oval', 'circle'],
  ['dash', 'bar'],
]);
const entities = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);
export function decimal(raw: string | null | undefined, fallback = 0) {
  if (raw == null) return fallback;
  requireInput(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw));
  const n = Number(raw);
  requireInput(Number.isFinite(n) && Math.abs(n) <= 1_000_000);
  return n;
}

// Read only explicit presentation values. The rest are reported by property
// name, never copied into CSS, links, an HTML parser or project extensions.
export class DrawioStyle {
  readonly losses = new Set<string>();
  private values = new Map<string, string>();
  private consumed = new Set<string>();
  constructor(raw: string) {
    withinBudget(raw.length <= 65536);
    const parts = raw.split(';');
    withinBudget(parts.length <= 128);
    for (const part of parts) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const key = eq === -1 ? 'shape' : part.slice(0, eq);
      if (!/^[a-zA-Z0-9._-]{1,64}$/.test(key)) {
        this.losses.add('style');
        continue;
      }
      if (this.values.has(key)) this.losses.add(key);
      this.values.set(key, eq === -1 ? part : part.slice(eq + 1));
    }
  }
  get(name: string) {
    this.consumed.add(name);
    return this.values.get(name);
  }
  flag(name: string) {
    const value = this.get(name);
    if (value !== undefined && value !== '1' && value !== '0')
      this.losses.add(name);
    return value === '1';
  }
  finish() {
    for (const key of this.values.keys())
      if (!this.consumed.has(key)) this.losses.add(key);
    return Array.from(this.losses);
  }
  hiddenLabel() {
    return (
      this.flag('noLabel') ||
      decimal(this.values.get('opacity'), 100) <= 0 ||
      decimal(this.values.get('textOpacity'), 100) <= 0 ||
      this.values.get('fontColor')?.toLowerCase() === 'none'
    );
  }
  text(label: string) {
    if (label && this.hiddenLabel()) {
      this.losses.add('hiddenLabel');
      return '';
    }
    withinBudget(label.length <= 16384);
    if (this.flag('html')) {
      // Text extraction cannot honor visibility controlled by CSS or script.
      // Avoid exposing hidden annotations in a plain-text fallback.
      if (
        /<(?:script|style|template|noscript)\b|<[^<>]*\s(?:hidden\b|style\s*=\s*["'][^"'<>]*(?:display|visibility|opacity)\s*:)/i.test(
          label,
        )
      ) {
        this.losses.add('hiddenLabel');
        return '';
      }
      // A single, non-recursive entity pass follows markup removal. The
      // output is plain text even if it still resembles an element.
      if (label.includes('<')) this.losses.add('html');
      label = label
        .replace(/<br\s*\/?>|<\/(?:div|p|li)>/gi, '\n')
        .replace(/<[^<>]*>/g, '')
        .replace(/\n$/, '')
        .replace(
          /&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,12});/gi,
          (original, token: string) => {
            if (token.startsWith('#')) {
              const hex = token[1].toLowerCase() === 'x';
              const cp = parseInt(token.slice(hex ? 2 : 1), hex ? 16 : 10);
              if (cp >= 32 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff))
                return String.fromCodePoint(cp);
            } else if (entities.has(token)) return entities.get(token)!;
            this.losses.add('html');
            return original;
          },
        );
      if (/[<>]/.test(label)) this.losses.add('html');
    }
    withinBudget(label.length <= MAX_TEXT);
    return label;
  }
  private number(name: string, fallback: number, min: number, max: number) {
    const value = decimal(this.get(name), fallback);
    if (value < min || value > max) this.losses.add(name);
    return Math.min(max, Math.max(min, value));
  }
  private color(key: string, fallback: string) {
    const value = this.get(key);
    if (!value) return fallback;
    if (/^(?:#[0-9a-f]{6}|none)$/i.test(value)) return value.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(value))
      return '#' + [...value.slice(1)].map((c) => c + c).join('');
    this.losses.add(key);
    return fallback;
  }
  appearance(edge: boolean, transparent = false): Record<string, Json> {
    const bits = this.number('fontStyle', 0, 0, 15);
    if (bits & 8 || !Number.isInteger(bits)) this.losses.add('fontStyle');
    const align = this.get('align') ?? 'center';
    if (!['left', 'right', 'center'].includes(align)) this.losses.add('align');
    const white = this.get('whiteSpace');
    if (white && white !== 'wrap') this.losses.add('whiteSpace');
    const font = this.get('fontFamily');
    if (font) this.losses.add('fontFamily');
    return {
      ...(!edge && {
        fill: this.color('fillColor', transparent ? 'none' : '#ffffff'),
      }),
      stroke: this.color('strokeColor', transparent ? 'none' : '#000000'),
      strokeWidth: this.number('strokeWidth', 1, 0, 32),
      textColor: this.color('fontColor', '#000000'),
      fontSize: this.number('fontSize', 12, 8, 96),
      fontWeight: bits & 1 ? 700 : 400,
      fontStyle: bits & 2 ? 'italic' : 'normal',
      textDecoration: bits & 4 ? 'underline' : 'none',
      opacity: this.number('opacity', 100, 0, 100) / 100,
      align: align === 'left' || align === 'right' ? align : 'center',
    };
  }
  shape() {
    const raw = this.get('shape') ?? 'rectangle';
    let kind = kinds.get(raw);
    if (
      !kind ||
      ['doubleEllipse', 'swimlane', 'group', 'cylinder3'].includes(raw)
    )
      this.losses.add('shape');
    if (this.flag('rounded')) {
      if (kind === 'rectangle') kind = 'rounded-rectangle';
      else this.losses.add('rounded');
    }
    return kind ?? 'rectangle';
  }
  marker(source: boolean) {
    const name = source ? 'startArrow' : 'endArrow',
      fill = source ? 'startFill' : 'endFill';
    const raw = this.get(name) ?? (source ? 'none' : 'classic');
    const marker = markers.get(raw);
    if (!marker || raw.endsWith('Thin')) this.losses.add(name);
    if (this.get(fill) === '0') {
      if (marker === 'filled-diamond') return 'diamond';
      if (marker !== 'none') this.losses.add(fill);
    }
    return marker ?? 'none';
  }
  anchor(source: boolean, attached: boolean) {
    const name = source ? 'exit' : 'entry';
    const x = this.get(name + 'X'),
      y = this.get(name + 'Y');
    if (x === undefined && y === undefined) return 'auto';
    const anchor = { x: decimal(x, -1), y: decimal(y, -1) };
    if (!attached || !isNormalizedConnectionAnchor(anchor)) {
      this.losses.add(name);
      return 'auto';
    }
    if (![0, 1].includes(anchor.x) && ![0, 1].includes(anchor.y))
      this.losses.add(name);
    return anchor;
  }
  routing() {
    const value = this.get('edgeStyle');
    if (value && value !== 'orthogonalEdgeStyle' && value !== 'none')
      this.losses.add('edgeStyle');
    if (this.flag('curved')) {
      this.losses.add('curved');
      return 'curved';
    }
    return value === 'orthogonalEdgeStyle' || value === 'elbowEdgeStyle'
      ? 'orthogonal'
      : 'straight';
  }
}
