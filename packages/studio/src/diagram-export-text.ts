const SVG = 'http://www.w3.org/2000/svg';
const HTML = 'http://www.w3.org/1999/xhtml';
const XML = 'http://www.w3.org/XML/1998/namespace';
const MAX_BOXES = 4_096;
const MAX_TEXT_ITEMS = 32_768;
const MAX_TEXT_LENGTH = 262_144;
const MAX_MEASUREMENTS = 65_536;

export class DiagramExportTextLimit extends Error {
  constructor() {
    super('The diagram exceeds the rich text export budget.');
  }
}

function svg(
  document: Document,
  tag: string,
  attributes: Record<string, number | string>,
) {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, String(value));
  return element;
}

/** Use standalone text lines for readers that ignore tspan positions. */
export function positionExportText(root: SVGSVGElement): void {
  const document = root.ownerDocument;
  const context = document.createElement('canvas').getContext('2d');
  const baselineOffsets = new Map<string, number>();
  for (const label of root.querySelectorAll('text')) {
    const spans = label.querySelectorAll(':scope > tspan');
    if (!spans.length) continue;

    const group = svg(document, 'g', {});
    const lineStyle = label.cloneNode(false) as SVGTextElement;
    for (const name of ['clip-path', 'opacity']) {
      const value = label.getAttribute(name);
      if (value !== null) group.setAttribute(name, value);
      lineStyle.removeAttribute(name);
    }
    let y = Number(label.getAttribute('y'));
    for (const span of spans) {
      y = Number(span.getAttribute('y') ?? y) + Number(span.getAttribute('dy'));
      const line = lineStyle.cloneNode(false) as SVGTextElement;
      const x = span.getAttribute('x');
      if (x !== null) line.setAttribute('x', x);
      const offset =
        span.getAttribute('dominant-baseline') === 'central'
          ? centralBaselineOffset(label, context, baselineOffsets)
          : 0;
      line.setAttribute('y', String(y + offset));
      line.textContent = span.textContent;
      group.append(line);
    }
    label.replaceWith(group);
  }
}

function centralBaselineOffset(
  label: SVGTextElement,
  context: CanvasRenderingContext2D | null,
  offsets: Map<string, number>,
): number {
  const size = Number(label.getAttribute('font-size'));
  const font = `${label.getAttribute('font-style')} ${label.getAttribute('font-weight')} ${size}px ${label.getAttribute('font-family')}`;
  const cached = offsets.get(font);
  if (cached !== undefined) return cached;
  let offset = size * 0.35;
  if (context) {
    context.font = font;
    const { fontBoundingBoxAscent, fontBoundingBoxDescent } =
      context.measureText('Mg');
    const measured = (fontBoundingBoxAscent - fontBoundingBoxDescent) / 2;
    if (Number.isFinite(measured)) offset = measured;
  }
  offsets.set(font, offset);
  return offset;
}

function htmlChild(element: Element, tag: string): element is HTMLElement {
  return element.namespaceURI === HTML && element.localName === tag;
}

const fontProperties = [
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
] as const;

function copyFont(source: HTMLElement, target: HTMLElement) {
  for (const property of fontProperties)
    target.style[property] = source.style[property];
}

function measuredBox(
  document: Document,
  source: HTMLElement,
  width: number,
  height: number,
  countItem: (length?: number) => void,
) {
  const box = document.createElement('div');
  // Use the live renderer's wrapping and alignment on an inert HTML copy.
  Object.assign(box.style, {
    width: `${width}px`,
    height: `${height}px`,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: source.style.justifyContent,
    overflow: 'hidden',
    overflowWrap: 'break-word',
    wordBreak: 'normal',
    whiteSpace: 'pre-wrap',
    lineHeight: '1.25',
  });
  copyFont(source, box);
  const runs: { span: HTMLSpanElement; fill: string }[] = [];
  for (const child of source.children) {
    countItem();
    if (!htmlChild(child, 'p')) continue;
    const paragraph = document.createElement('p');
    paragraph.style.margin = '0';
    paragraph.style.flex = child.style.flex;
    paragraph.style.textAlign = child.style.textAlign;
    paragraph.style.minHeight = '1.25em';
    for (const run of child.children) {
      const value = htmlChild(run, 'span') ? run.textContent : '';
      countItem(value?.length);
      if (!value || !htmlChild(run, 'span')) continue;
      const span = document.createElement('span');
      copyFont(run, span);
      span.style.textDecoration = run.style.textDecoration;
      span.textContent = value;
      paragraph.append(span);
      runs.push({
        span,
        fill: run.style.color || source.style.color || 'var(--ink)',
      });
    }
    box.append(paragraph);
  }
  return { box, runs };
}

type Line = { left: number; top: number; bottom: number; wraps: boolean };

function measureLine(
  range: Range,
  text: Text,
  start: number,
  end: number,
  countMeasurement: () => void,
): Line | undefined {
  countMeasurement();
  range.setStart(text, start);
  range.setEnd(text, end);
  let line: Line | undefined;
  for (const rect of range.getClientRects()) {
    // A break or hanging whitespace can add a zero-width rectangle.
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (!line) {
      line = {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        wraps: false,
      };
    } else if (Math.abs(line.top - rect.top) > 0.1) {
      line.wraps = true;
      break;
    } else {
      line.left = Math.min(line.left, rect.left);
      line.bottom = Math.max(line.bottom, rect.bottom);
    }
  }
  return line;
}

function fitLine(
  offsets: number[],
  first: number,
  measure: (start: number, end: number) => Line | undefined,
) {
  const end = offsets.length - 1;
  let last = first + 1;
  let line = measure(offsets[first], offsets[last]);
  // Grow from the current line so repeated measurements never cover a long
  // paragraph's entire remaining sequence of rectangles.
  while (last < end) {
    const next = Math.min(end, first + (last - first) * 2);
    const measured = measure(offsets[first], offsets[next]);
    if (!measured?.wraps) {
      last = next;
      line = measured;
      continue;
    }
    let high = next - 1;
    while (last < high) {
      const middle = Math.floor((last + high + 1) / 2);
      const fragment = measure(offsets[first], offsets[middle]);
      if (fragment?.wraps) high = middle - 1;
      else {
        last = middle;
        line = fragment;
      }
    }
    break;
  }
  return { last, line };
}

function* lineFragments(
  range: Range,
  text: Text,
  bottom: number,
  countMeasurement: () => void,
) {
  const measure = (start: number, end: number) =>
    measureLine(range, text, start, end, countMeasurement);
  // Measure around tabs so the HTML tab stops survive as explicit SVG positions.
  for (const match of text.data.matchAll(/[^\t\r\n]+/g)) {
    const start = match.index;
    const end = start + match[0].length;
    const whole = measure(start, end);
    if (!whole) continue;
    if (whole.top >= bottom) return;
    if (!whole.wraps) {
      yield { ...whole, value: match[0] };
      continue;
    }
    const offsets = [start];
    for (const character of match[0])
      offsets.push(offsets[offsets.length - 1] + character.length);
    for (let first = 0; first < offsets.length - 1;) {
      const { last, line } = fitLine(offsets, first, measure);
      if (line && line.top >= bottom) return;
      if (line)
        yield {
          ...line,
          value: text.data.slice(offsets[first], offsets[last]),
        };
      first = last;
    }
  }
}

/** Use browser layout for line fragments and retain selectable native SVG text. */
export function convertExportRichText(root: SVGSVGElement): void {
  const objects = [...root.querySelectorAll('foreignObject')];
  if (!objects.length) return;
  if (objects.length > MAX_BOXES) throw new DiagramExportTextLimit();

  const document = root.ownerDocument;
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '0',
    height: '0',
    visibility: 'hidden',
    pointerEvents: 'none',
  });
  const range = document.createRange();
  const canvas = document.createElement('canvas').getContext('2d');
  const fontAscents = new Map<string, number>();
  let measuredItems = 0;
  let measuredText = 0;
  let measurements = 0;
  const countItem = (length = 0) => {
    measuredText += length;
    if (++measuredItems > MAX_TEXT_ITEMS || measuredText > MAX_TEXT_LENGTH)
      throw new DiagramExportTextLimit();
  };
  const countMeasurement = () => {
    if (++measurements > MAX_MEASUREMENTS) throw new DiagramExportTextLimit();
  };
  document.body.append(host);
  try {
    for (const [index, object] of objects.entries()) {
      const source = object.firstElementChild;
      const x = Number(object.getAttribute('x'));
      const y = Number(object.getAttribute('y'));
      const width = Number(object.getAttribute('width'));
      const height = Number(object.getAttribute('height'));
      if (![x, y, width, height].every(Number.isFinite))
        throw new DiagramExportTextLimit();
      if (!source || !htmlChild(source, 'div') || width <= 0 || height <= 0) {
        object.remove();
        continue;
      }
      const id = `rich-export-${index + 1}`;
      const clip = svg(document, 'clipPath', { id });
      clip.append(svg(document, 'rect', { x, y, width, height }));
      const group = svg(document, 'g', {});
      const text = svg(document, 'g', {
        'clip-path': `url(#${id})`,
        opacity: object.getAttribute('opacity') ?? 1,
      });
      group.append(clip, text);

      const { box, runs } = measuredBox(
        document,
        source,
        width,
        height,
        countItem,
      );
      host.replaceChildren(box);
      const bounds = box.getBoundingClientRect();
      for (const { span, fill } of runs) {
        const node = span.firstChild as Text;
        const style = document.defaultView!.getComputedStyle(span);
        const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        let ascent = fontAscents.get(font);
        if (ascent === undefined) {
          if (canvas) canvas.font = font;
          ascent = canvas?.measureText('Mg').fontBoundingBoxAscent;
          if (ascent === undefined || !Number.isFinite(ascent))
            ascent = parseFloat(style.fontSize) * 0.8;
          fontAscents.set(font, ascent);
        }
        for (const fragment of lineFragments(
          range,
          node,
          bounds.bottom,
          countMeasurement,
        )) {
          if (fragment.bottom <= bounds.top) continue;
          const element = svg(document, 'text', {
            x: x + fragment.left - bounds.left,
            y: y + fragment.top - bounds.top + ascent,
            fill,
            'font-family': style.fontFamily,
            'font-size': style.fontSize,
            'font-weight': style.fontWeight,
            'font-style': style.fontStyle,
            'text-decoration': span.style.textDecorationLine || 'none',
            direction: style.direction,
            'text-anchor': style.direction === 'rtl' ? 'end' : 'start',
          });
          element.setAttributeNS(XML, 'xml:space', 'preserve');
          element.textContent = fragment.value;
          text.append(element);
        }
      }
      object.replaceWith(group);
    }
  } finally {
    host.remove();
  }
}
