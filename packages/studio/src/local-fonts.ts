import { isLocalFontId, sha256, type LocalFontId } from '@koxora/project';

const maxFonts = 8;
const maxBytes = 4 * 1024 * 1024;
const maxExpanded = 16 * 1024 * 1024;
const database = 'koxora.fonts.v1';
const storeName = 'faces';

type StoredFont = {
  id: LocalFontId;
  name: string;
  bytes: ArrayBuffer;
};
type ActiveFont = Omit<StoredFont, 'bytes'> & { face: FontFace };
export class FontError extends Error {
  constructor(readonly reason: 'limit' | 'invalid' | 'storage') {
    super(reason);
  }
}

// WOFF2's header size is advisory. Bound both the original tables and the
// transformed Brotli stream from the variable-length directory as well.
function boundedWoff2(view: DataView, count: number) {
  let offset = 48;
  const compressed = view.getUint32(20);
  function uintBase128() {
    let number = 0;
    for (let i = 0; i < 5 && offset < view.byteLength; i++) {
      const byte = view.getUint8(offset++);
      if (!i && byte === 0x80) return NaN;
      number = number * 128 + (byte & 127);
      if (byte < 128) return number;
    }
    return NaN;
  }
  let expanded = 12 + count * 16;
  let transformed = 0;
  for (let i = 0; i < count; i++) {
    if (offset >= view.byteLength) return false;
    const flags = view.getUint8(offset++);
    const tag = flags & 63;
    let outline = tag === 10 || tag === 11;
    if (tag === 63) {
      if (offset + 4 > view.byteLength) return false;
      const explicit = view.getUint32(offset);
      outline = explicit === 0x676c7966 || explicit === 0x6c6f6361;
      offset += 4;
    }
    const size = uintBase128();
    const unchanged = flags >> 6 === (outline ? 3 : 0);
    expanded += Math.ceil(size / 4) * 4;
    transformed += unchanged ? size : uintBase128();
  }
  return (
    compressed > 0 &&
    compressed + offset <= view.byteLength &&
    expanded <= maxExpanded &&
    transformed <= maxExpanded
  );
}

/** Check the container before letting the browser's OpenType sanitizer decode it. */
export function fontFormat(bytes: ArrayBuffer) {
  if (bytes.byteLength < 44 || bytes.byteLength > maxBytes) return;
  const header = new DataView(bytes);
  const signature = header.getUint32(0);
  const woff = signature === 0x774f4646;
  const woff2 = signature === 0x774f4632;
  const flavor = woff || woff2 ? header.getUint32(4) : signature;
  // Exclude collections and non-sfnt files.
  const otf = flavor === 0x4f54544f;
  if (!otf && flavor !== 0x00010000 && flavor !== 0x74727565) return;
  const count = header.getUint16(woff || woff2 ? 12 : 4);
  if (!count || count > 128) return;
  const length = bytes.byteLength;
  if (woff || woff2) {
    const expanded = header.getUint32(16);
    if (
      header.getUint32(8) !== length ||
      header.getUint16(14) !== 0 ||
      expanded < 12 + count * 16 ||
      expanded > maxExpanded
    )
      return;
    if (woff2) return boundedWoff2(header, count) ? 'woff2' : undefined;
  }
  const start = woff ? 44 : 12;
  const stride = woff ? 20 : 16;
  const end = start + count * stride;
  if (end > length) return;
  let expanded = 12 + 16 * count;
  for (let entry = start; entry < end; entry += stride) {
    const offset = header.getUint32(entry + (woff ? 4 : 8));
    const size = header.getUint32(entry + (woff ? 8 : 12));
    if ((size && offset < end) || offset + size > length) return;
    if (woff) {
      const original = header.getUint32(entry + 12);
      if (original < size) return;
      expanded += 4 * Math.ceil(original / 4);
    }
  }
  if (woff && expanded !== header.getUint32(16)) return;
  return woff ? 'woff' : otf ? 'otf' : 'ttf';
}

function cleanName(value: string) {
  return Array.from(
    value
      .normalize('NFC')
      .replace(/[^\p{L}\p{M}\p{N} ._()-]/gu, '')
      .trim(),
  )
    .slice(0, 48)
    .join('')
    .trim();
}

export async function readFontFile(file: File): Promise<StoredFont> {
  const extension = file.name
    .match(/\.(ttf|otf|woff|woff2)$/i)?.[1]
    .toLowerCase();
  if (!extension || !file.size || file.size > maxBytes)
    throw new FontError('invalid');
  const bytes = await file.arrayBuffer();
  const format = fontFormat(bytes);
  // OpenType can also contain TrueType outlines.
  if (format !== extension && !(extension === 'otf' && format === 'ttf'))
    throw new FontError('invalid');
  const id: LocalFontId = `koxora-font-${await sha256(new Uint8Array(bytes))}`;
  return {
    id,
    name: cleanName(file.name.slice(0, -extension.length - 1)) || id.slice(-8),
    bytes,
  };
}

async function decode({ id, name, bytes }: StoredFont): Promise<ActiveFont> {
  try {
    // Passing a binary buffer cannot cause CSS or URLs to be evaluated.
    const face = await new FontFace(id, bytes).load();
    return { id, name, face };
  } catch {
    throw new FontError('invalid');
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    let blocked = false;
    request.onupgradeneeded = () =>
      request.result.createObjectStore(storeName, { keyPath: 'id' });
    request.onerror = () => reject(new FontError('storage'));
    request.onblocked = () => {
      blocked = true;
      reject(new FontError('storage'));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

/** Check capacity and write atomically, even when two Studio windows import together. */
async function storedFonts(change?: StoredFont | LocalFontId) {
  const db = await openDatabase();
  try {
    return await new Promise<StoredFont[]>((resolve, reject) => {
      const tx = db.transaction(storeName, change ? 'readwrite' : 'readonly');
      const store = tx.objectStore(storeName);
      let result: StoredFont[] = [];
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(new FontError('storage'));
      if (!change) {
        const read = store.getAll(undefined, maxFonts);
        read.onsuccess = () => {
          result = read.result;
        };
      } else if (typeof change === 'string') store.delete(change);
      else {
        const existing = store.getKey(change.id);
        const count = store.count();
        count.onsuccess = () => {
          if (existing.result === undefined && count.result >= maxFonts) {
            reject(new FontError('limit'));
            tx.abort();
          } else store.put(change);
        };
      }
    });
  } finally {
    db.close();
  }
}

const listeners = new Set<() => void>();
let snapshot: { fonts: ActiveFont[]; unreadable: boolean } = {
  fonts: [],
  unreadable: false,
};
export function localFontSnapshot() {
  return snapshot;
}
export function subscribeToFonts(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
function publish(fonts: ActiveFont[], unreadable = snapshot.unreadable) {
  snapshot = { fonts, unreadable };
  listeners.forEach((callback) => callback());
}
async function restore() {
  const fonts: ActiveFont[] = [];
  let failed = false;
  try {
    for (const entry of await storedFonts()) {
      try {
        if (
          !isLocalFontId(entry?.id) ||
          typeof entry.name !== 'string' ||
          !entry.name ||
          entry.name.length > 96 ||
          cleanName(entry.name) !== entry.name ||
          !(entry.bytes instanceof ArrayBuffer) ||
          !fontFormat(entry.bytes) ||
          entry.id !==
            `koxora-font-${await sha256(new Uint8Array(entry.bytes))}`
        ) {
          failed = true;
          continue;
        }
        const loaded = await decode(entry);
        document.fonts.add(loaded.face);
        fonts.push(loaded);
      } catch {
        failed = true;
      }
    }
  } catch {
    failed = true;
  }
  publish(fonts, failed);
}

let startup: Promise<void> | undefined;
export function restoreLocalFonts() {
  return (startup ??= restore());
}

export async function importLocalFont(file: File) {
  await restoreLocalFonts();
  const entry = await readFontFile(file);
  const loaded = await decode(entry);
  await storedFonts(entry);
  const other = snapshot.fonts.filter((font) => font.id !== entry.id);
  document.fonts.add(loaded.face);
  const previous = snapshot.fonts.find((font) => font.id === entry.id);
  if (previous) document.fonts.delete(previous.face);
  publish([loaded, ...other]);
  return loaded.name;
}

export async function removeLocalFont(id: LocalFontId) {
  await storedFonts(id);
  const existing = snapshot.fonts.find((font) => font.id === id);
  if (existing) document.fonts.delete(existing.face);
  publish(snapshot.fonts.filter((font) => font.id !== id));
}
