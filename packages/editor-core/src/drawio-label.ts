import {
  fromPlainText,
  plainText,
  TEXT_FONT_KEYS,
  type FontFamily,
  type RichText,
  type TextParagraph,
  type TextStyle,
} from '@koxora/project';
import { withinBudget } from './drawio-source';
import { MAX_TEXT } from './shapes';

export interface DrawioLabel {
  text: string;
  richText?: RichText;
}
export const MAX_DRAWIO_LABEL = 16384;
type Alignment = TextParagraph['align'];
type Format = Partial<TextStyle>;
const families = new Map<string, FontFamily>(
  TEXT_FONT_KEYS.map((key) => [key.replaceAll('-', ' '), key]),
);
for (const [name, id] of [
  ['sans-serif', 'sans'],
  ['monospace', 'mono'],
  ['trebuchet ms', 'trebuchet'],
  ['segoe ui', 'segoe'],
  ['times new roman', 'times'],
  ['courier new', 'courier'],
  ['palatino linotype', 'palatino'],
  ['dejavu sans', 'dejavu'],
  ['liberation sans', 'liberation'],
] as const)
  families.set(name, id);

export function drawioFont(raw: string, losses: Set<string>) {
  const name = raw
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .toLowerCase();
  const key = families.get(name);
  if (!key) losses.add('fontFamily');
  return key;
}

const entities = new Map([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);
function decode(text: string, losses: Set<string>) {
  // One pass only. Decoded text never goes back to the markup scanner.
  return text.replace(
    /&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,12});/gi,
    (original, token: string) => {
      if (token.startsWith('#')) {
        const hex = token[1].toLowerCase() === 'x';
        const cp = parseInt(token.slice(hex ? 2 : 1), hex ? 16 : 10);
        if (cp >= 32 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff))
          return String.fromCodePoint(cp);
      } else if (entities.has(token)) return entities.get(token)!;
      losses.add('html');
      return original;
    },
  );
}

interface Frame {
  tag: string;
  style: Format;
  align: Alignment;
  block: boolean;
  start: number;
}
function color(raw: string) {
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw))
    return '#' + [...raw.slice(1)].map((c) => c + c).join('');
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(
    raw,
  );
  if (rgb && rgb.slice(1).every((n) => Number(n) <= 255))
    return (
      '#' +
      rgb
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    );
}

// Only fixed native style tokens can leave this function. Do not hand input to
// a DOM, a stylesheet engine, an image decoder or a font loader.
function property(frame: Frame, key: string, raw: string, losses: Set<string>) {
  const value = raw.trim().toLowerCase();
  const style = frame.style;
  if (key === 'font-family') {
    const font = drawioFont(value, losses);
    if (font) style.fontFamily = font;
  } else if (key === 'font-weight' && /^(bold|normal|400|700)$/.test(value))
    style.fontWeight = value === 'bold' || value === '700' ? 700 : 400;
  else if (key === 'font-style' && (value === 'normal' || value === 'italic'))
    style.fontStyle = value;
  else if (
    key === 'text-decoration' &&
    (value === 'underline' || value === 'none')
  )
    style.textDecoration = value;
  else if (
    key === 'text-align' &&
    frame.block &&
    (value === 'left' || value === 'right' || value === 'center')
  )
    frame.align = value;
  else if (key === 'font-size' && /^\d{1,2}(?:\.\d+)?px$/.test(value)) {
    const size = Number(value.slice(0, -2));
    if (size >= 8 && size <= 96) style.fontSize = size;
    else losses.add('html');
  } else if (key === 'color') {
    const hex = color(value);
    if (hex) style.textColor = hex;
    else losses.add('html');
  } else losses.add('html');
}

// Inspect complete declarations. A transparent background is harmless, while
// copying transparent foreground text would publish a hidden annotation.
function hidden(key: string, raw: string) {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/!\s*important$/, '')
    .trimEnd();
  if (key === 'display')
    return ![
      'inline',
      'block',
      'inline-block',
      'flex',
      'inline-flex',
      'contents',
    ].includes(value);
  if (key === 'visibility' || key === 'content-visibility')
    return value !== 'visible';
  if (key === 'filter' || key === '-webkit-filter') return value !== 'none';
  if (key === 'opacity') return !(Number(value.replace(/%$/, '')) > 0);
  if (key === 'font' || key === 'font-size')
    return /(?:^|\s)[+-]?(?:0+(?:\.0*)?|\.0+)(?:[a-z]+|%)?(?=$|\s|\/)|\(/.test(
      value,
    );
  return (
    (key === 'color' || key === '-webkit-text-fill-color') &&
    hiddenTextColor(value)
  );
}

export function hiddenTextColor(raw: string) {
  const value = raw.trim().toLowerCase();
  if (
    value === 'none' ||
    /transparent|^#(?:[\da-f]{3}0|[\da-f]{6}00)$/.test(value)
  )
    return true;
  // Both comma-separated rgba() and modern rgb(... / alpha) are common.
  if (
    value.includes('/') ||
    (/^(?:rgba?|hsla?)\(/.test(value) && value.split(',').length === 4)
  ) {
    const start = Math.max(value.lastIndexOf('/'), value.lastIndexOf(','));
    const alpha = value
      .slice(start + 1, -1)
      .trim()
      .replace(/%$/, '');
    return !value.endsWith(')') || !(Number(alpha) > 0);
  }
  return false;
}

function attributes(frame: Frame, source: string, losses: Set<string>) {
  const attribute =
    /\s+([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/y;
  while (attribute.lastIndex < source.length) {
    const item = attribute.exec(source);
    if (!item) return false;
    const name = item[1].toLowerCase();
    const value = decode(item[2] ?? item[3] ?? item[4] ?? '', losses);
    if (
      name === 'hidden' ||
      (name === 'aria-hidden' && value.toLowerCase() === 'true')
    )
      return false;
    if (name === 'style') {
      // Visibility tricks, including escaped or commented declarations, cannot
      // safely be flattened into a public label.
      if (/\\|\/\*|&/.test(value)) return false;
      for (const part of value.split(';')) {
        if (!part.trim()) continue;
        const split = part.indexOf(':');
        if (split < 0) losses.add('html');
        else {
          const key = part.slice(0, split).trim().toLowerCase();
          const raw = part.slice(split + 1);
          if (hidden(key, raw)) return false;
          property(frame, key, raw, losses);
        }
      }
    } else if (name === 'align' && frame.block)
      property(frame, 'text-align', value, losses);
    else if (name === 'face' && frame.tag === 'font')
      property(frame, 'font-family', value, losses);
    else if (name === 'color' && frame.tag === 'font') {
      if (hidden('color', value)) return false;
      property(frame, 'color', value, losses);
    } else losses.add('html');
  }
  return true;
}

export function drawioLabel(
  raw: string,
  html: boolean,
  align: Alignment,
  losses: Set<string>,
  caption?: { style: Format; aligned: boolean },
): DrawioLabel {
  withinBudget(raw.length <= MAX_DRAWIO_LABEL);
  const label = raw.replace(/\r\n?/g, '\n');
  if (!html) {
    withinBudget(label.length <= MAX_TEXT);
    if (
      label &&
      caption &&
      (caption.aligned || Object.keys(caption.style).length)
    ) {
      const richText = fromPlainText(label, align);
      for (const p of richText.paragraphs)
        for (const run of p.runs) run.style = caption.style;
      return { text: label, richText };
    }
    return { text: label };
  }
  function hide() {
    losses.add('hiddenLabel');
    return { text: '' };
  }
  const paragraphs: TextParagraph[] = [];
  const stack: Frame[] = [
    { tag: '', block: false, start: 0, style: caption?.style ?? {}, align },
  ];
  let current: TextParagraph | undefined;
  function paragraph(frame: Frame) {
    if (!current) {
      withinBudget(paragraphs.length <= MAX_TEXT);
      current = { align: frame.align, runs: [] };
      paragraphs.push(current);
    }
    return current;
  }
  function append(text: string, frame: Frame) {
    if (!text) return;
    const parts = decode(text, losses).split('\n');
    for (const [i, part] of parts.entries()) {
      if (i) current = undefined;
      const p = paragraph(frame);
      if (!part) continue;
      const last = p.runs.at(-1);
      if (last && last.style === frame.style) last.text += part;
      else p.runs.push({ text: part, style: frame.style });
    }
  }

  // Scan tags in source order. Quoted '>' is attribute data, never label text.
  const tagPattern =
    /<(\/?)([a-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/iy;
  let tags = 0;
  let cursor = 0;
  let afterBlock = false;
  while (cursor < label.length) {
    const frame = stack.at(-1)!;
    const at = label.indexOf('<', cursor);
    if (at === -1) {
      if (!afterBlock || label.slice(cursor).trim())
        append(label.slice(cursor), frame);
      break;
    }
    const between = label.slice(cursor, at);
    if (!afterBlock || between.trim()) append(between, frame);
    afterBlock = false;
    if (!/[a-z/!?]/i.test(label[at + 1] ?? '')) {
      append('<', frame);
      cursor = at + 1;
      continue;
    }
    tagPattern.lastIndex = at;
    const match = tagPattern.exec(label);
    if (!match) return hide();
    cursor = tagPattern.lastIndex;
    withinBudget(++tags <= 1024);
    const tag = match[2].toLowerCase();
    if (
      [
        'script',
        'style',
        'template',
        'noscript',
        'iframe',
        'object',
        'svg',
        'math',
        'head',
        'title',
        'textarea',
        'details',
        'dialog',
      ].includes(tag)
    )
      return hide();
    if (match[1]) {
      if (stack.length === 1 || frame.tag !== tag || match[3].trim()) {
        losses.add('html');
        continue;
      }
      if (frame.block) {
        if (frame.start === paragraphs.length) paragraph(frame);
        current = undefined;
        afterBlock = true;
      }
      stack.pop();
      continue;
    }
    const block = ['div', 'p', 'li'].includes(tag);
    const next: Frame = {
      tag,
      block,
      start: paragraphs.length,
      style: { ...frame.style },
      align: frame.align,
    };
    if (tag === 'strong' || tag === 'b') next.style.fontWeight = 700;
    else if (tag === 'i' || tag === 'em') next.style.fontStyle = 'italic';
    else if (tag === 'u') next.style.textDecoration = 'underline';
    else if (!['br', 'span', 'font', 'div', 'p'].includes(tag))
      losses.add('html');
    const tail = match[3].trimEnd();
    const selfClosing = tail.endsWith('/');
    if (
      !attributes(
        next,
        selfClosing ? tail.slice(0, -1).trimEnd() : tail,
        losses,
      )
    )
      return hide();
    if (tag === 'br') {
      paragraph(frame);
      current = undefined;
    } else if (
      !selfClosing &&
      !['img', 'hr', 'input', 'meta', 'link', 'wbr', 'source'].includes(tag)
    ) {
      if (block) current = undefined;
      withinBudget(stack.length <= 32);
      stack.push(next);
    }
  }
  if (stack.length !== 1) losses.add('html');
  const richText: RichText = { version: 1, paragraphs };
  const text = plainText(richText);
  withinBudget(text.length <= MAX_TEXT);
  const formatted =
    caption?.aligned ||
    paragraphs.some(
      (p) =>
        p.align !== align ||
        p.runs.some((run) => Object.keys(run.style).length),
    );
  return text && formatted ? { text, richText } : { text };
}

export function appendCaption(
  parent: DrawioLabel,
  child: DrawioLabel,
  align: Alignment,
): DrawioLabel {
  if (!child.text) return parent;
  if (!parent.text) return child;
  const text = parent.text + '\n' + child.text;
  withinBudget(text.length <= MAX_TEXT);
  if (!parent.richText && !child.richText) return { text };
  const richText = parent.richText ?? fromPlainText(parent.text, align);
  richText.paragraphs.push(
    ...(child.richText ?? fromPlainText(child.text, align)).paragraphs,
  );
  return { text, richText };
}
