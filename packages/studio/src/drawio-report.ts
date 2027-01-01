import type {
  DrawioDeviceMode,
  DrawioImport,
  DrawioReport,
} from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Page } from '@koxora/project';

const labelNotes = [
  ['html', 'drawio.formattingLoss'],
  ['hiddenLabel', 'drawio.hiddenLabels'],
  ['fontFamily', 'drawio.fontFallback'],
  ['image', 'drawio.imageLoss'],
  ['imageAspect', 'drawio.imageAspect'],
] as const;

// Keep the preview and the saved review on the same counts and remedies.
// These are source-cell changes, including entries without a visible shape.
export function drawioSummary(
  page: Page,
  report: DrawioReport,
  numbers: Intl.NumberFormat,
) {
  const {
    changes,
    formattedLabels,
    embeddedImages,
    skippedImages,
    skippedLinks,
  } = report;
  const devices = changes.filter((row) => row.device).length;
  const lanes = changes.filter((row) => row.lane);
  const folded = lanes.filter((row) => row.fold);
  const counts: [MessageKey, string][] = [];
  const notes: MessageKey[] = [];
  function count(key: MessageKey, value: number) {
    counts.push([key, numbers.format(value)]);
  }
  count('drawio.layers', page.layers.length);
  count('ribbon.shapes', page.nodes.length);
  count('ribbon.connections', page.connections.length);
  if (devices) {
    count('drawio.recognized', devices);
    notes.push('drawio.deviceHint');
  }
  if (lanes.length) {
    count('drawio.lanes', lanes.filter((row) => row.lane === 'native').length);
    notes.push('drawio.laneHint');
  }
  if (folded.length) {
    count('drawio.collapsedLanes', folded.length);
    count(
      'drawio.expandedLanes',
      folded.filter((row) => row.fold === 'expanded').length,
    );
    notes.push('drawio.expandHint');
  }
  if (formattedLabels) count('drawio.formattedLabels', formattedLabels);
  if (embeddedImages) count('drawio.embeddedImages', embeddedImages);
  if (skippedImages) count('drawio.skippedImages', skippedImages);
  counts.push([
    'drawio.report',
    numbers.format(changes.length) + ' / ' + numbers.format(report.total),
  ]);
  if (skippedLinks) count('drawio.skippedLinks', skippedLinks);
  for (const [property, key] of labelNotes)
    if (changes.some((row) => row.properties.includes(property)))
      notes.push(key);
  return { counts, notes };
}

// Keep a source field on one line. Escape separators, URI punctuation,
// direction overrides and the escape character itself without losing identity.
function field(value: string) {
  return (
    '"' +
    value.replace(
      /[\p{C}\p{Zl}\p{Zp}"\\<>:/|]/gu,
      (ch) => '\\u{' + ch.codePointAt(0)!.toString(16) + '}',
    ) +
    '"'
  );
}

export const reportLimit = 2 * 1024 * 1024;

function* reportLines(
  candidate: DrawioImport,
  locale: string,
  deviceMode?: DrawioDeviceMode,
) {
  const t = (key: MessageKey) => translate(locale, key);
  const numbers = new Intl.NumberFormat(locale);
  const pages = candidate.project.documents[0].pages;
  yield 'Koxora Studio | draw.io | 1';
  yield t('drawio.reportHeading');
  yield t('workspace.pages') + ' · ' + numbers.format(pages.length);
  if (deviceMode) {
    const key = deviceMode === 'rectangle' ? 'rectangles' : deviceMode;
    yield t('drawio.devices') + ' · ' + t(`drawio.${key}`);
  }
  yield t('drawio.scope');
  yield t('drawio.review');
  for (const [index, page] of pages.entries()) {
    const report = candidate.reports[index];
    const { counts, notes } = drawioSummary(page, report, numbers);
    yield '';
    yield numbers.format(index + 1) +
      ' / ' +
      numbers.format(pages.length) +
      ' · ' +
      field(page.title);
    for (const [key, value] of counts) yield t(key) + ' · ' + value;
    for (const key of notes) yield t(key);
    if (report.pageLinks.length) {
      yield t('drawio.pageLinks') +
        ' · ' +
        numbers.format(report.pageLinks.length);
      for (const { id, pageIndex } of report.pageLinks)
        yield '  ' + field(id) + ' → ' + numbers.format(pageIndex + 1);
    }
    yield t(
      report.changes.length ? 'drawio.reportCells' : 'drawio.reportNoChanges',
    );
    for (const { id, properties } of report.changes) {
      // The importer reserves whitespace for this synthetic page-level row.
      const source = id === '<mxGraphModel …>' ? 'mxGraphModel' : field(id);
      yield '  ' + source + ' · ' + properties.join(', ');
    }
  }
}

export function drawioReportBytes(
  candidate: DrawioImport,
  locale: string,
  deviceMode?: DrawioDeviceMode,
) {
  const encoder = new TextEncoder();
  const bytes = new Uint8Array(reportLimit);
  let size = 0;
  // Stop as soon as the complete UTF-8 output would exceed the desktop
  // envelope. No partial download or native request on overflow.
  for (const line of reportLines(candidate, locale, deviceMode)) {
    const { read, written } = encoder.encodeInto(
      line + '\n',
      bytes.subarray(size),
    );
    if (read !== line.length + 1) return null;
    size += written;
  }
  return bytes.subarray(0, size);
}
