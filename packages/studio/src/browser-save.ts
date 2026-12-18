/** File System Access is optional even in secure browsing contexts. */
interface PickerWindow extends Window {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
}
export function canPickProjectFile(browser: PickerWindow): boolean {
  return (
    browser.isSecureContext &&
    browser.top === browser &&
    typeof browser.showSaveFilePicker === 'function'
  );
}

export function projectFilename(title: string): string {
  const clean = title
    .normalize('NFC')
    .trim()
    .replace(/\.koxora$/i, '')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]+/gu, '-')
    .replace(/^[. ]+|[. ]+$/gu, '');
  // Leave space for the extension even on file systems limited by UTF-8 bytes.
  const encoder = new TextEncoder();
  let name = '',
    length = 0;
  for (const character of clean) {
    length += encoder.encode(character).length;
    if (length > 180) break;
    name += character;
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
    name = '_' + name;
  return (name.trimEnd().replace(/[. ]+$/gu, '') || 'Koxora') + '.koxora';
}

export async function savePickedProject(
  browser: PickerWindow,
  title: string,
  description: string,
  serialize: () => Promise<Uint8Array>,
): Promise<void> {
  if (!browser.showSaveFilePicker) throw new Error('File picker unavailable');
  let file: FileSystemFileHandle;
  try {
    // Open during transient user activation, even if a background save is running.
    file = await browser.showSaveFilePicker({
      suggestedName: projectFilename(title),
      types: [{ description, accept: { 'application/zip': ['.koxora'] } }],
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    throw error;
  }
  // Serialize before opening the writable stream. Never retain a handle or
  // turn a cancelled or denied file request into an unexpected download.
  const bytes = await serialize();
  const stream = await file.createWritable();
  try {
    await stream.write(new Uint8Array(bytes));
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => undefined);
    throw error;
  }
}
