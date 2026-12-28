import { crc32 } from '@koxora/project';

export const drawioBytes = 2 * 1024 * 1024;
export const drawioImageStyleLimit = 512 * 1024;
export class DrawioError extends Error {
  constructor(
    readonly code: 'invalid' | 'limit' | 'image' | 'imageLimit' = 'invalid',
  ) {
    super(code);
  }
}
export function requireInput(value: unknown): asserts value {
  if (!value) throw new DrawioError();
}
export function withinBudget(value: unknown): asserts value {
  if (!value) throw new DrawioError('limit');
}
const utf8 = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];

// One budget per file, including image metadata and all compressed pages.
export class DrawioBudget {
  private remaining = 8 * 1024 * 1024;
  private elements = 0;
  private attributes = 0;
  private readonly until = performance.now() + 10000;
  constructor(readonly signal: AbortSignal) {}
  check() {
    this.signal.throwIfAborted();
    withinBudget(performance.now() <= this.until);
  }
  spend(size: number) {
    this.check();
    this.remaining -= size;
    withinBudget(this.remaining >= 0);
  }
  xml(input: string) {
    this.spend(encoder.encode(input).length);
    // No entity definitions, DTD, stylesheet, CDATA or other instructions
    // may reach the XML parser, even inside another carrier.
    const source = input
      .trim()
      .replace(/^<\?xml\s[^?]*\?>/, '')
      .replace(/<!--(?:[^-]|-(?!-))*-->/g, '');
    requireInput(!source.includes('<!') && !source.includes('<?'));
    withinBudget((source.match(/</g)?.length ?? 0) <= 32000);
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    const root = doc.documentElement;
    requireInput(
      !doc.doctype &&
        root &&
        !doc.getElementsByTagNameNS('*', 'parsererror').length,
    );
    const visit = (item: Element, depth: number) => {
      withinBudget(depth <= 32 && ++this.elements <= 16000);
      this.attributes += item.attributes.length;
      withinBudget(item.attributes.length <= 64 && this.attributes <= 64000);
      for (const attr of item.attributes) {
        withinBudget(
          attr.name.length <= 128 &&
            attr.value.length <=
              (item === root && attr.name === 'content'
                ? drawioBytes
                : item.tagName === 'mxCell' && attr.name === 'style'
                  ? drawioImageStyleLimit
                  : 65536),
        );
      }
      for (const child of item.children) visit(child, depth + 1);
    };
    visit(root, 1);
    this.check();
    return root;
  }
  async inflate(bytes: Uint8Array<ArrayBuffer>, format: CompressionFormat) {
    withinBudget(bytes.length > 0 && bytes.length <= drawioBytes);
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream(format), { signal: this.signal });
    const reader = stream.getReader();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        this.spend(value.length);
        size += value.length;
        withinBudget(size <= 4 * 1024 * 1024 && size <= 200 * bytes.length);
        parts.push(value.slice());
      }
      return utf8.decode(await new Blob(parts).arrayBuffer());
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
}

function uniqueModel(values: string[]) {
  if (!values.length) throw new DrawioError('image');
  requireInput(values.length === 1);
  const raw = values[0].trim();
  return /^%3c/i.test(raw) ? decodeURIComponent(raw) : raw;
}

// Never hand an image carrier to a renderer. Inspect only its structure and
// editable text chunks. Ordinary artwork belongs to the artwork importer.
async function png(bytes: Uint8Array<ArrayBuffer>, budget: DrawioBudget) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const payloads: string[] = [];
  let offset = 8,
    chunks = 0,
    end = false,
    image = false;
  while (offset < bytes.length) {
    withinBudget(++chunks <= 2048);
    requireInput(offset + 12 <= bytes.length && !end);
    const length = view.getUint32(offset);
    const start = offset + 8,
      stop = start + length;
    requireInput(
      stop + 4 <= bytes.length &&
        crc32(bytes.subarray(offset + 4, stop)) === view.getUint32(stop),
    );
    const type = utf8.decode(bytes.subarray(offset + 4, start));
    requireInput(/^[A-Za-z]{4}$/.test(type));
    if (chunks === 1) {
      requireInput(type === 'IHDR' && length === 13);
      const width = view.getUint32(start),
        height = view.getUint32(start + 4);
      withinBudget(width && height && width * height <= 16_777_216);
    } else requireInput(type !== 'IHDR');
    if (type === 'IDAT') image = true;
    if (type === 'IEND') {
      requireInput(!length);
      end = true;
    }
    if (['tEXt', 'zTXt', 'iTXt'].includes(type)) {
      const data = bytes.subarray(start, stop),
        n = data.indexOf(0);
      requireInput(n > 0 && n <= 79);
      if (utf8.decode(data.subarray(0, n)) === 'mxfile') {
        requireInput(!payloads.length);
        let cursor = n + 1,
          compressed = type === 'zTXt';
        if (type === 'iTXt') {
          requireInput(data[cursor] === 0 || data[cursor] === 1);
          compressed = data[cursor++] === 1;
        }
        if (type !== 'tEXt') requireInput(data[cursor++] === 0);
        if (type === 'iTXt')
          for (let i = 0; i < 2; i++) {
            cursor = data.indexOf(0, cursor) + 1;
            requireInput(cursor > 0);
          }
        const body = data.subarray(cursor);
        payloads.push(
          compressed
            ? await budget.inflate(body, 'deflate')
            : utf8.decode(body),
        );
      }
    }
    offset = stop + 4;
  }
  requireInput(end && image);
  return uniqueModel(payloads);
}

export function onlyElements(element: Element) {
  for (const child of element.childNodes)
    requireInput(
      child.nodeType === 1 ||
        (child.nodeType === 3 && !child.textContent?.trim()),
    );
  return Array.from(element.children);
}

export async function* drawioPages(
  bytes: Uint8Array<ArrayBuffer>,
  title: string,
  budget: DrawioBudget,
) {
  withinBudget(bytes.length <= drawioBytes);
  const image = pngSignature.every((b, i) => bytes[i] === b);
  let root = budget.xml(image ? await png(bytes, budget) : utf8.decode(bytes));
  if (!image && root.localName === 'svg') {
    const values: string[] = [];
    if (root.hasAttribute('content'))
      values.push(root.getAttribute('content')!);
    for (const element of root.getElementsByTagNameNS('*', 'metadata')) {
      if (
        !element.children.length &&
        /^(?:<|%3c)mxfile/i.test(element.textContent.trim())
      )
        values.push(element.textContent);
    }
    root = budget.xml(uniqueModel(values));
  }
  if (root.tagName === 'mxGraphModel') {
    yield { model: root, title, id: null };
    return;
  }
  requireInput(root.tagName === 'mxfile');
  const pages = onlyElements(root);
  requireInput(pages.length);
  withinBudget(pages.length <= 32);
  const seen = new Set<string>();
  for (const [i, page] of pages.entries()) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    budget.check();
    requireInput(page.tagName === 'diagram');
    const id = page.getAttribute('id');
    if (id !== null) {
      requireInput(id && !seen.has(id));
      seen.add(id);
    }
    let model: Element;
    if (page.children.length) {
      const children = onlyElements(page);
      requireInput(children.length === 1);
      model = children[0];
    } else {
      const encoded = page.textContent.trim();
      withinBudget(encoded.length <= drawioBytes);
      requireInput(
        /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) && encoded.length % 4 === 0,
      );
      const binary = atob(encoded);
      requireInput(btoa(binary) === encoded);
      const compressed = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const decoded = await budget.inflate(compressed, 'deflate-raw');
      model = budget.xml(decodeURIComponent(decoded));
    }
    requireInput(model.tagName === 'mxGraphModel');
    yield {
      model,
      id,
      title: page.getAttribute('name')?.trim() || title + ' ' + (i + 1),
    };
  }
}
