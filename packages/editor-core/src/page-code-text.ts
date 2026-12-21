import {
  canonical,
  fromPlainText,
  isRichText,
  plainText,
  type Connection,
  type Node,
  type RichText,
} from '@koxora/project';
import { readRichText } from './rich-text';
import { CONNECTION_KEY, jsonObject, MAX_TEXT } from './shapes';

type Item = Node | Connection;
type CodeText = { text: string } | { richText: RichText };

// A plain label can represent multiple lines only if their alignment and
// formatting agree. Mixed runs stay explicit so edits need not flatten them.
function uniform(value: RichText) {
  const align = value.paragraphs[0].align;
  const runs = value.paragraphs.flatMap((p) => p.runs);
  const style = runs[0]?.style ?? {};
  const key = canonical(style);
  return value.paragraphs.every((p) => p.align === align) &&
    runs.every((r) => canonical(r.style) === key)
    ? { align, style }
    : null;
}

export function codeText(item: Item): CodeText {
  const raw =
    'kind' in item
      ? (item as Node).content?.text
      : jsonObject(item.extensions[CONNECTION_KEY]).label;
  if (typeof raw !== 'string') return { text: '' };
  const existing = readRichText(item);
  return existing && !uniform(existing)
    ? { richText: structuredClone(existing) }
    : { text: raw };
}

export function readCodeText(
  item: Item | undefined,
  data: Record<string, unknown>,
  path: string,
  field: 'text' | 'label' = 'text',
): { text: string; richText?: RichText } {
  if (data.richText !== undefined) {
    if (Object.hasOwn(data, field) || !isRichText(data.richText))
      throw new Error(path + '.richText');
    return {
      text: plainText(data.richText),
      richText: structuredClone(data.richText),
    };
  }
  const old = item ? codeText(item) : { text: '' };
  if ('richText' in old) throw new Error(path + '.richText');
  const text = data[field] === undefined && !old.text ? '' : data[field];
  if (typeof text !== 'string' || text.length > MAX_TEXT)
    throw new Error(path + '.' + field);
  if (!item || text === old.text) return { text };
  const existing = readRichText(item);
  if (!existing) return { text };
  const format = uniform(existing);
  if (!format || text.includes('\r')) throw new Error(path + '.' + field);
  const richText = fromPlainText(text, format.align);
  for (const paragraph of richText.paragraphs)
    for (const run of paragraph.runs) run.style = { ...format.style };
  return { text, richText };
}
