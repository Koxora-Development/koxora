import { packByteLimit } from '@koxora/i18n';
import { DEFAULT_LIMITS, parseJson } from '@koxora/project';
import { parseLanguagePack } from './language-packs';
import { readPersonalPalette, type PersonalPalette } from './interface-colors';

const root = 'https://koxora.app/marketplace/';
const catalogFile = 'studio-0.4.json';
const nextFile = 'studio-0.5.json';
const missing = Symbol('missing feed');

export interface OfferRelease {
  revision: number;
  minimumStudio: '0.4.0' | '0.4.1' | '0.5.0';
  changes: string;
  license: string;
  credits: string;
  sourceRevision: string;
}

function plain(value: unknown, limit: number): value is string {
  return (
    typeof value === 'string' &&
    value.length <= limit &&
    !!value.trim() &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(value) &&
    !/<\/?[a-z][^>]*>|https?:\/\//i.test(value)
  );
}

function releaseData(data: unknown, sourceRevision: unknown): OfferRelease {
  if (
    !record(data) ||
    Object.keys(data).length !== 5 ||
    typeof sourceRevision !== 'string' ||
    !/^[a-f0-9]{40}$/.test(sourceRevision)
  )
    return invalid();
  const { revision, minimumStudio, changes, license, credits } = data;
  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    revision > 999999 ||
    (minimumStudio !== '0.4.0' &&
      minimumStudio !== '0.4.1' &&
      minimumStudio !== '0.5.0') ||
    !plain(changes, 240) ||
    !plain(license, 100) ||
    (credits !== '' && !plain(credits, 240))
  )
    return invalid();
  return { revision, minimumStudio, changes, license, credits, sourceRevision };
}

interface Asset {
  file: string;
  bytes: number;
  sha256: string;
}
interface Publisher {
  id: string;
  name: string;
  status: 'official' | 'verified' | 'community';
}
export type Offer = Asset & {
  id: string;
  publisher: Publisher;
  release?: OfferRelease;
} & (
    | { kind: 'project'; locale: string; title: string; preview: Asset }
    | {
        kind: 'language';
        locale: string;
        label?: string;
        count: number;
        preview: string;
      }
    | { kind: 'appearance'; preview: PersonalPalette }
  );
export type Catalog = { items: Offer[] };

export function projectTemplateSource(
  item: Extract<Offer, { kind: 'project' }>,
) {
  return {
    key: [item.publisher.id, item.id, item.locale].join('/'),
    sha256: item.sha256,
    ...(item.release && { revision: item.release.revision }),
  };
}

function invalid(): never {
  throw new Error('Invalid Marketplace data');
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function label(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 100 &&
    !!value.trim() &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value)
  );
}
function asset(value: unknown, suffix: string, max: number): Asset {
  if (!record(value)) return invalid();
  const { file, bytes, sha256 } = value;
  if (
    typeof file !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,95}$/.test(file) ||
    !file.endsWith(suffix) ||
    file.includes('..') ||
    typeof bytes !== 'number' ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > max ||
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(sha256)
  )
    return invalid();
  return { file, bytes, sha256 };
}

export function parseAppearance(input: unknown) {
  const appearance = readPersonalPalette(input);
  if (
    !appearance ||
    !label(appearance.name) ||
    (appearance.light && !Object.keys(appearance.light).length) ||
    (appearance.dark && !Object.keys(appearance.dark).length) ||
    !record(input) ||
    Object.keys(input).length !== Object.keys(appearance).length ||
    Object.keys(input).some((key) => !Object.hasOwn(appearance, key))
  )
    return invalid();
  return appearance;
}

// Catalogs and palettes have only integer-valued fields. Match the builder's
// distinction between 2 and 2.0 without interpreting numbers inside strings.
function marketplaceJson(text: string, limit: number) {
  if (text.length > limit) return invalid();
  let value: unknown;
  try {
    value = parseJson(new TextEncoder().encode(text), '$', {
      ...DEFAULT_LIMITS,
      jsonBytes: limit,
    });
  } catch {
    return invalid();
  }
  let quoted = false;
  for (let at = 0; at < text.length; at++) {
    const token = text[at];
    if (quoted && token === '\\') at++;
    else if (token === '"') quoted = !quoted;
    else if (!quoted && /[.eE]/.test(token) && /[0-9]/.test(text[at - 1]))
      return invalid();
  }
  return value;
}

export function parseAppearanceFile(text: string) {
  return parseAppearance(marketplaceJson(text, 2048));
}

// The original row must remain usable by Studio 0.4.0. Newer clients
// select one extended asset without changing its publisher or identity.
const basicFields = [
  'version',
  'name',
  'accent',
  'surface',
  'brightness',
  'contrast',
] as const;
function appearanceAsset(row: Record<string, unknown>) {
  const original = asset(row, '.appearance.json', 2048);
  const base = parseAppearance(row.preview);
  if (Object.keys(base).length !== basicFields.length) return invalid();
  if (!Object.hasOwn(row, 'enhanced')) return { ...original, preview: base };
  const { enhanced } = row;
  if (!record(enhanced) || Object.keys(enhanced).length !== 4) return invalid();
  const extended = asset(enhanced, '.appearance.json', 2048);
  const preview = parseAppearance(enhanced.preview);
  if (
    extended.file === original.file ||
    basicFields.some((key) => preview[key] !== base[key])
  )
    return invalid();
  return { ...extended, preview };
}

// The feed may add or remove items, but cannot supply URLs, markup, commands
// or arbitrary file formats. Every asset is a single filename on our host.
export function parseCatalog(payload: unknown): Offer[] {
  return readOffers(payload, false);
}

export function parseVersionedCatalog(payload: unknown): Offer[] {
  return readOffers(payload, true);
}

function readOffers(payload: unknown, versioned: boolean): Offer[] {
  if (
    !record(payload) ||
    payload.schema !== (versioned ? 2 : 1) ||
    !Array.isArray(payload.items) ||
    payload.items.length > (versioned ? 384 : 192) ||
    (versioned && (!payload.items.length || Object.keys(payload).length !== 4))
  )
    return invalid();
  // The trusted site assigns publishers independently of the files.
  // Never infer a badge from a workbook, title, display name or file name.
  if (!Array.isArray(payload.publishers) || payload.publishers.length > 80)
    return invalid();
  const publishers = new Map<string, Publisher>();
  for (const author of payload.publishers) {
    if (!record(author) || (versioned && Object.keys(author).length !== 3))
      return invalid();
    const { id, name, status } = author;
    if (
      typeof id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,39}$/.test(id) ||
      publishers.has(id) ||
      !label(name) ||
      name.length > 60 ||
      (status !== 'official' &&
        status !== 'verified' &&
        status !== 'community') ||
      (status === 'official'
        ? id !== 'koxora' || name !== 'Koxora'
        : id === 'koxora' ||
          name.trim().normalize('NFKC').toLowerCase() === 'koxora')
    )
      return invalid();
    publishers.set(id, { id, name, status });
  }
  const seen = new Set<string>();
  return payload.items.map((row: unknown): Offer => {
    if (!record(row)) return invalid();
    const { id, locale, kind, preview, title, count } = row;
    const publisher =
      typeof row.publisher === 'string' && publishers.get(row.publisher);
    if (!publisher || 'badge' in row || 'verified' in row || 'official' in row)
      return invalid();
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(id))
      return invalid();
    const details = versioned
      ? { release: releaseData(row.release, payload.sourceRevision) }
      : {};
    if (versioned) {
      const size =
        kind === 'project'
          ? 10
          : kind === 'language'
            ? 10 + Number('label' in row)
            : 8 + Number('enhanced' in row);
      if (
        Object.keys(row).length !== size ||
        ('enhanced' in row && details.release?.minimumStudio === '0.4.0')
      )
        return invalid();
    }
    if (kind === 'appearance') {
      const key = 'appearance/' + publisher.id + '/' + id;
      if (seen.has(key)) return invalid();
      seen.add(key);
      return {
        ...details,
        publisher,
        id,
        kind,
        ...appearanceAsset(row),
      };
    }
    if ('enhanced' in row) return invalid();
    if (
      typeof locale !== 'string' ||
      locale.length > 32 ||
      !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(locale) ||
      new Intl.Locale(locale).baseName !== locale
    )
      return invalid();
    const key =
      kind === 'project'
        ? 'project/' + publisher.id + '/' + id + '/' + locale
        : 'language/' + locale;
    if (seen.has(key)) return invalid();
    seen.add(key);
    if (kind === 'project' && label(title))
      return {
        ...details,
        publisher,
        id,
        locale,
        kind,
        title,
        preview: asset(preview, '.png', 256 * 1024),
        ...asset(row, '.template.koxora', 4 * 1024 * 1024),
      };
    if (
      kind === 'language' &&
      (row.label === undefined ||
        (label(row.label) && row.label.length <= 60)) &&
      label(preview) &&
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count > 0 &&
      count <= 2048
    )
      return {
        ...details,
        publisher,
        id,
        locale,
        kind,
        count,
        ...(row.label && { label: row.label }),
        preview,
        ...asset(row, '.json', packByteLimit),
      };
    return invalid();
  });
}

export async function fetchCatalog(signal: AbortSignal): Promise<Catalog> {
  let limit = 512 * 1024;
  let bytes;
  let parse = parseVersionedCatalog;
  try {
    bytes = await requestFile(nextFile, limit, signal);
  } catch (error) {
    // Only the explicit absence of a feed permits a legacy request.
    if (error !== missing || signal.aborted) throw error;
    parse = parseCatalog;
    limit = 96 * 1024;
    bytes = await requestFile(catalogFile, limit, signal);
  }
  if (signal.aborted) return invalid();
  return {
    items: parse(
      marketplaceJson(
        new TextDecoder('utf-8', { fatal: true }).decode(bytes),
        limit,
      ),
    ),
  };
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}

async function sameFile(file: Asset, bytes: Uint8Array<ArrayBuffer>) {
  return bytes.length === file.bytes && (await digest(bytes)) === file.sha256;
}

// Reconstruct the site's canonical JSON from the effective, validated
// dictionary. A matching locale alone does not establish its provenance.
export async function languageIdentity(dictionary: unknown) {
  const bytes = new TextEncoder().encode(
    JSON.stringify(dictionary, null, 2) + '\n',
  );
  return { bytes: bytes.length, sha256: await digest(bytes) };
}

export async function sameLanguage(
  offer: Extract<Offer, { kind: 'language' }>,
  dictionary: unknown,
) {
  const file = await languageIdentity(dictionary);
  return offer.bytes === file.bytes && offer.sha256 === file.sha256;
}

async function verified(file: Asset, signal?: AbortSignal) {
  const bytes = await requestFile(file.file, file.bytes, signal);
  if (!(await sameFile(file, bytes))) return invalid();
  return bytes;
}
export async function downloadOffer(offer: Offer) {
  const bytes = await verified(offer);
  if (offer.kind === 'project') return { kind: offer.kind, bytes };
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (offer.kind === 'appearance') {
    const appearance = parseAppearanceFile(text);
    if (JSON.stringify(offer.preview) !== JSON.stringify(appearance))
      return invalid();
    return { kind: offer.kind, appearance };
  }
  const pack = parseLanguagePack(text);
  if (
    pack.locale !== offer.locale ||
    (offer.label !== undefined && pack.label !== offer.label) ||
    !(await sameLanguage(offer, pack)) ||
    Object.keys(pack.messages).length !== offer.count ||
    pack.messages['project.create'] !== offer.preview
  )
    return invalid();
  return { kind: offer.kind, text, pack };
}

export async function previewImage(asset: Asset, signal: AbortSignal) {
  const bytes = await verified(asset, signal);
  const view = new DataView(bytes.buffer);
  if (
    bytes.length < 24 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(12) !== 0x49484452 ||
    !view.getUint32(16) ||
    !view.getUint32(20) ||
    view.getUint32(16) > 1600 ||
    view.getUint32(20) > 800
  )
    return invalid();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return 'data:image/png;base64,' + btoa(binary);
}

async function requestFile(
  filename: string,
  limit: number,
  signal?: AbortSignal,
) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return invalid();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(
    abort,
    filename === catalogFile || filename === nextFile ? 6000 : 15000,
  );
  try {
    const response = await fetch(root + filename, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (
      response.redirected ||
      (response.url && response.url !== root + filename)
    )
      return invalid();
    if (
      filename === nextFile &&
      (response.status === 404 || response.status === 410)
    )
      throw missing;
    if (response.status !== 200 || !response.body) return invalid();
    // Bound decoded bytes even for compressed or chunked transfers.
    const buffer = new Uint8Array(limit);
    const reader = response.body.getReader();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > limit - size) return invalid();
      buffer.set(value, size);
      size += value.length;
    }
    return buffer.slice(0, size);
  } finally {
    signal?.removeEventListener('abort', abort);
    clearTimeout(timer);
    controller.abort();
  }
}
