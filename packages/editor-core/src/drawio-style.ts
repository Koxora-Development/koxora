import {
  isNormalizedConnectionAnchor,
  type EndpointMarker,
  type Json,
  type TextParagraph,
  type TextStyle,
} from '@koxora/project';
import {
  drawioFont,
  drawioLabel,
  hiddenTextColor,
  MAX_DRAWIO_LABEL,
  type DrawioLabel,
} from './drawio-label';
import { drawioShape } from './drawio-shapes';
import { supportsLabelPosition, type ShapeKind } from './shapes';
import {
  drawioImageStyleLimit,
  requireInput,
  withinBudget,
} from './drawio-source';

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
    withinBudget(raw.length <= drawioImageStyleLimit);
    // diagrams.net usually omits ";base64" because semicolons separate
    // style fields. Accept the standard spelling only inside the image value.
    const style = raw.replace(
      /(^|;)image=(data:image\/[a-z0-9.+-]{1,48});base64,/gi,
      '$1image=$2,',
    );
    if (style.length > 65536) {
      // Unsupported image types still get a frame and a loss entry. Only the
      // decoder decides which media types can be opened.
      const source =
        /(?:^|;)image=data:image\/[a-z0-9.+-]{1,48},([a-z0-9+/]+={0,2})(?:;|$)/i.exec(
          style,
        );
      withinBudget(source && style.length - source[1].length <= 65536);
    }
    const parts = style.split(';', 129);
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
      hiddenTextColor(this.values.get('fontColor') ?? '')
    );
  }
  alignment(fallback: TextParagraph['align'] = 'center') {
    const align = this.get('align') ?? fallback;
    if (!['left', 'right', 'center'].includes(align)) this.losses.add('align');
    return align === 'left' || align === 'right' ? align : 'center';
  }
  text(label: string, parentAlign?: TextParagraph['align']): DrawioLabel {
    const html = this.flag('html');
    if (label && this.hiddenLabel()) {
      withinBudget(label.length <= MAX_DRAWIO_LABEL);
      this.losses.add('hiddenLabel');
      return { text: '' };
    }
    // A separate caption loses its own cell on import. Preserve its explicit
    // overrides on the runs, inheriting unspecified attributes from the edge.
    return drawioLabel(
      label,
      html,
      this.alignment(parentAlign),
      this.losses,
      parentAlign ? this.captionStyle() : undefined,
    );
  }
  private captionStyle() {
    const style: Partial<TextStyle> = {};
    if (this.values.has('fontStyle')) Object.assign(style, this.fontStyle());
    if (this.values.has('fontSize'))
      style.fontSize = this.number('fontSize', 12, 8, 96);
    if (this.values.has('fontColor'))
      style.textColor = this.color('fontColor', '#000000');
    const name = this.get('fontFamily');
    const font = name && drawioFont(name, this.losses);
    if (font) style.fontFamily = font;
    return { style, aligned: this.values.has('align') };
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
  private fontStyle() {
    const bits = this.number('fontStyle', 0, 0, 15);
    if (bits & 8 || !Number.isInteger(bits)) this.losses.add('fontStyle');
    return {
      fontWeight: bits & 1 ? 700 : 400,
      fontStyle: bits & 2 ? 'italic' : 'normal',
      textDecoration: bits & 4 ? 'underline' : 'none',
    } as const;
  }
  appearance(edge: boolean, transparent = false): Record<string, Json> {
    const white = this.get('whiteSpace');
    if (white && white !== 'wrap') this.losses.add('whiteSpace');
    const font = this.get('fontFamily');
    const fontFamily = font && drawioFont(font, this.losses);
    return {
      ...(!edge && {
        fill: this.color('fillColor', transparent ? 'none' : '#ffffff'),
      }),
      stroke: this.color('strokeColor', transparent ? 'none' : '#000000'),
      strokeWidth: this.number('strokeWidth', 1, 0, 32),
      textColor: this.color('fontColor', '#000000'),
      ...(fontFamily && { fontFamily }),
      fontSize: this.number('fontSize', 12, 8, 96),
      ...this.fontStyle(),
      opacity: this.number('opacity', 100, 0, 100) / 100,
      align: this.alignment(),
    };
  }
  shape() {
    return drawioShape(this);
  }
  nodeAppearance(kind: ShapeKind, transparent: boolean, embedded: boolean) {
    const style = this.appearance(false, transparent || embedded);
    if (!supportsLabelPosition(kind)) return style;
    const position = this.get('verticalLabelPosition') ?? 'middle';
    const align = this.get('verticalAlign');
    if (position === 'bottom' || position === 'top')
      style.labelPosition = position === 'bottom' ? 'below' : 'above';
    else if (position !== 'middle') this.losses.add('verticalLabelPosition');
    if (
      align &&
      align !==
        (position === 'bottom'
          ? 'top'
          : position === 'top'
            ? 'bottom'
            : 'middle')
    )
      this.losses.add('verticalAlign');
    const horizontal = this.get('labelPosition');
    if (horizontal && horizontal !== 'center') this.losses.add('labelPosition');
    if (embedded) {
      // Filling a native vector would recolor all its paths.
      if (style.fill !== 'none') this.losses.add('fillColor');
      style.fill = 'none';
      style.cornerRadius = 0;
    }
    return style;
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
