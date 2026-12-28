import {
  MANAGED_ARTWORK_KEY,
  MAX_VECTOR_BYTES,
  ProjectError,
  readArtwork,
  sha256,
  validatePngPixels,
  VECTOR_MEDIA_TYPE,
  type Asset,
  type Project,
} from '@koxora/project';
import { DrawioBudget, DrawioError } from './drawio-source';
import type { DrawioStyle } from './drawio-style';

// The host supplies the same normalizer used for Insert → Image / Custom SVG.
// Only decoded pixels or validated vector primitives may enter a project.
export type DrawioArtworkDecoder = (
  source: Uint8Array<ArrayBuffer>,
  vector: boolean,
) => Promise<{ mediaType: string; bytes: Uint8Array }>;

export interface DrawioPicture {
  asset: Asset;
  ratio: number;
  parts: number;
}

function imageLimit(ok: unknown): asserts ok {
  if (!ok) throw new DrawioError('imageLimit');
}

// Called only after readArtwork has checked the complete PNG structure,
// chunk lengths and CRCs. Discard ancillary metadata before bitmap decoding,
// including any nested draw.io document, compressed text or color profile.
function pixelsOnly(source: Uint8Array) {
  const view = new DataView(
    source.buffer,
    source.byteOffset,
    source.byteLength,
  );
  const result = new Uint8Array(source.length);
  result.set(source.subarray(0, 8));
  let written = 8;
  for (let at = 8; at < source.length;) {
    const end = at + 12 + view.getUint32(at);
    const type = view.getUint32(at + 4);
    // Keep critical chunks and tRNS (palette or color-key transparency).
    if (!(type & 0x20000000) || type === 0x74524e53) {
      result.set(source.subarray(at, end), written);
      written += end - at;
    }
    at = end;
  }
  return result.subarray(0, written);
}

/** One cache and work budget per input, shared by every page. */
export class DrawioImages {
  private readonly cache = new Map<string, DrawioPicture | null>();
  private sources = 0;
  private pixels = 0;
  private placements = 0;
  private parts = 0;
  private vectorBytes = 0;
  private rasterBytes = 0;
  private outputBytes = 0;

  constructor(
    private readonly budget: DrawioBudget,
    private readonly normalize: DrawioArtworkDecoder | undefined,
    private readonly project: Project,
    private readonly makeId: () => string,
  ) {}

  async read(style: DrawioStyle) {
    this.budget.check();
    const raw = style.get('image');
    let picture: DrawioPicture | null = null;
    if (raw && !style.losses.has('image') && !style.losses.has('shape')) {
      if (!this.cache.has(raw)) {
        this.cache.set(raw, await this.decode(raw));
        this.budget.check();
      }
      picture = this.cache.get(raw) ?? null;
    }
    if (!picture) style.losses.add('image');
    else {
      imageLimit(++this.placements <= 256);
      this.parts += picture.parts;
      if (picture.parts) this.vectorBytes += picture.asset.size;
      // Even if the renderer shares URLs, an SVG export repeats each image.
      else this.rasterBytes += picture.asset.size;
      imageLimit(
        this.parts <= 8192 &&
          this.vectorBytes <= 4 * 1024 * 1024 &&
          this.rasterBytes <= 16 * 1024 * 1024,
      );
    }
    return picture;
  }

  private async decode(raw: string): Promise<DrawioPicture | null> {
    const match = /^data:image\/(png|svg\+xml),([a-z0-9+/]+={0,2})$/i.exec(raw);
    if (!match || match[2].length % 4 || !this.normalize) return null;
    imageLimit(++this.sources <= 64);
    const vector = match[1].toLowerCase() === 'svg+xml';
    const binary = atob(match[2]);
    if (btoa(binary) !== match[2]) return null;
    this.budget.spend(binary.length);
    if (vector) imageLimit(binary.length <= MAX_VECTOR_BYTES);
    let source = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    let normalized: Awaited<ReturnType<DrawioArtworkDecoder>>;
    try {
      if (!vector) {
        const png = readArtwork('image/png', source);
        if (png.type !== 'png') return null;
        this.pixels += png.width * png.height;
        imageLimit(this.pixels <= 8_388_608);
        source = pixelsOnly(source);
        await validatePngPixels(source);
      }
      this.budget.check();
      normalized = await this.normalize(source, vector);
      this.budget.check();
    } catch (error) {
      this.budget.check();
      if (error instanceof DrawioError) throw error;
      if (error instanceof ProjectError && error.code === 'tooLarge')
        throw new DrawioError('imageLimit');
      // Unsupported or corrupt graphics leave an editable frame and a report
      // entry. Resource limits and cancellation always stop the whole import.
      if (
        error instanceof ProjectError ||
        error instanceof TypeError ||
        error instanceof DOMException
      )
        return null;
      throw error;
    }
    const { mediaType, bytes } = normalized;
    if (mediaType !== (vector ? VECTOR_MEDIA_TYPE : 'image/png')) return null;
    const art = readArtwork(mediaType, bytes);
    const hash = await sha256(bytes);
    this.budget.check();
    const { assets, files } = this.project;
    let asset = assets.find(
      (item) => item.sha256 === hash && item.mediaType === mediaType,
    );
    if (!asset) {
      this.outputBytes += bytes.length;
      imageLimit(this.outputBytes <= 8 * 1024 * 1024);
      asset = {
        id: this.makeId(),
        path: 'assets/' + hash,
        sha256: hash,
        size: bytes.length,
        mediaType,
        extensions: { [MANAGED_ARTWORK_KEY]: 1 },
      };
      files[asset.path] = bytes;
      assets.push(asset);
    }
    return {
      asset,
      ratio:
        art.type === 'png'
          ? art.width / art.height
          : art.viewBox[2] / art.viewBox[3],
      parts: art.type === 'vector' ? art.parts.length : 0,
    };
  }
}
