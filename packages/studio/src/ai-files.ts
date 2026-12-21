import type { Provider, SentFile } from './ai-context';
import { byteSize } from './ai-history';

const textExtensions =
  'txt md markdown csv tsv json jsonl mmd mermaid dot gv sql yaml yml xml log'.split(
    ' ',
  );
const formats = new Map<string, string>([
  ...textExtensions.map((ext) => [ext, 'text/plain'] as const),
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['pdf', 'application/pdf'],
] as const);
export type ChatFile = {
  name: string;
  mime: string;
  data: string;
};
type Failure =
  'ai.filesLimit' | 'ai.filesInvalid' | 'ai.filesPdf' | 'ai.filesDuplicate';

export function fileLabel({ name, mime }: ChatFile): SentFile {
  return { name, icon: mime.startsWith('image/') ? 'picture' : 'file' };
}

export function acceptsPdf(provider: Provider) {
  return provider === 'anthropic' || provider === 'openai';
}
export function acceptedFiles(provider: Provider) {
  return Array.from(formats.keys())
    .filter((ext) => ext !== 'pdf' || acceptsPdf(provider))
    .map((ext) => '.' + ext)
    .join(',');
}

function matchesHeader(bytes: Uint8Array, mime: string) {
  const starts = (header: string, offset = 0) =>
    header
      .split('')
      .every((ch, index) => bytes[offset + index] === ch.charCodeAt(0));
  switch (mime) {
    case 'image/png':
      return starts('\x89PNG\r\n\x1a\n');
    case 'image/jpeg':
      return starts('\xff\xd8\xff');
    case 'image/webp':
      return starts('RIFF') && starts('WEBP', 8);
    case 'application/pdf':
      return starts('%PDF-');
    default:
      return false;
  }
}
function encode(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x4000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(binary);
}
export function fileBytes(file: ChatFile) {
  if (file.mime === 'text/plain') return byteSize(file.data);
  return (
    (file.data.length * 3) / 4 -
    (file.data.endsWith('==') ? 2 : file.data.endsWith('=') ? 1 : 0)
  );
}

// A selection is all-or-nothing. Reject oversized files before reading them.
// Never use a path, trust a browser-supplied MIME type or execute file contents.
export async function readChatFiles(
  existing: ChatFile[],
  files: File[],
  provider: Provider,
): Promise<ChatFile[] | Failure> {
  const result = [...existing];
  if (result.length + files.length > 4) return 'ai.filesLimit';
  let total = existing.reduce((sum, file) => sum + fileBytes(file), 0);
  let text = existing.reduce(
    (sum, file) => sum + (file.mime === 'text/plain' ? fileBytes(file) : 0),
    0,
  );
  for (const file of files) {
    const { name, size } = file;
    const dot = name.lastIndexOf('.');
    const mime = formats.get(name.slice(dot + 1).toLowerCase());
    if (
      !mime ||
      dot <= 0 ||
      !size ||
      byteSize(name) > 255 ||
      /[\\/:\p{Cc}\p{Bidi_Control}]/u.test(name)
    )
      return 'ai.filesInvalid';
    if (mime === 'application/pdf' && !acceptsPdf(provider))
      return 'ai.filesPdf';
    if (result.some((item) => item.name === name)) return 'ai.filesDuplicate';
    total += size;
    if (mime === 'text/plain') text += size;
    if (total > 4 * 1024 * 1024 || text > 256 * 1024) return 'ai.filesLimit';
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length !== size) return 'ai.filesInvalid';
      if (mime === 'text/plain') {
        const data = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (
          !data.trim() ||
          data.startsWith('\ufeff') ||
          /\p{Cc}/u.test(data.replace(/[\n\r\t]/g, ''))
        )
          return 'ai.filesInvalid';
        result.push({ name, mime, data });
      } else {
        if (!matchesHeader(bytes, mime)) return 'ai.filesInvalid';
        result.push({ name, mime, data: encode(bytes) });
      }
    } catch {
      return 'ai.filesInvalid';
    }
  }
  return result;
}
