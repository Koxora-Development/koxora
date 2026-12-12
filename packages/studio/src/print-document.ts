type PrintSheet = Readonly<{
  svg: string;
  width: number;
  height: number;
}>;

const rootClass = 'studio-print-document';
const sheetClass = 'studio-print-sheet';
let disposeCurrentPrint: (() => void) | undefined;

function imageUrl(svg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the print sheet'));
    };
    reader.onerror = () => reject(reader.error);
    // Data images isolate SVG references and work with the desktop img-src CSP.
    reader.readAsDataURL(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    );
  });
}

export function clearPrintDocument(): void {
  disposeCurrentPrint?.();
}

export async function printStudioDocument(
  sheets: readonly PrintSheet[],
  launch: () => void | Promise<void>,
): Promise<void> {
  const first = sheets[0];
  if (
    !first ||
    !Number.isFinite(first.width) ||
    !Number.isFinite(first.height) ||
    first.width <= 0 ||
    first.height <= 0 ||
    sheets.some(
      ({ width, height }) => width !== first.width || height !== first.height,
    )
  )
    throw new Error('Print paper sizes must match');

  clearPrintDocument();
  const root = document.createElement('div');
  root.className = rootClass;
  // The application's [hidden] rule has priority over print styles.
  root.style.display = 'none';
  const style = document.createElement('style');
  style.media = 'print';
  style.textContent = `
    @page { size: ${first.width}pt ${first.height}pt; margin: 0; }
    html, body {
      width: auto !important;
      height: auto !important;
      min-width: 0 !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: visible !important;
      background: white !important;
    }
    body > :not(.${rootClass}) { display: none !important; }
    .${rootClass} {
      display: block !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .${sheetClass} {
      width: ${first.width}pt;
      height: ${first.height}pt;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .${sheetClass} + .${sheetClass} {
      break-before: page;
      page-break-before: always;
    }
    .${sheetClass} > img {
      display: block;
      width: 100%;
      height: 100%;
    }
  `;

  function dispose() {
    window.removeEventListener('afterprint', afterPrint);
    root.remove();
    style.remove();
    if (disposeCurrentPrint === dispose) disposeCurrentPrint = undefined;
  }
  function afterPrint() {
    // Give the print engine a frame to take ownership of the prepared content.
    window.requestAnimationFrame(dispose);
  }
  disposeCurrentPrint = dispose;

  try {
    for (const { svg } of sheets) {
      const source = await imageUrl(svg);
      if (disposeCurrentPrint !== dispose) return;
      const image = new Image();
      image.alt = '';
      image.src = source;
      await image.decode();
      if (disposeCurrentPrint !== dispose) return;
      const sheet = document.createElement('div');
      sheet.className = sheetClass;
      sheet.append(image);
      root.append(sheet);
    }
    document.head.append(style);
    document.body.append(root);
    window.addEventListener('afterprint', afterPrint, { once: true });
    await launch();
    // Desktop IPC may return while the print dialog is still being opened.
  } catch (error) {
    if (disposeCurrentPrint !== dispose) return;
    dispose();
    throw error;
  }
}
