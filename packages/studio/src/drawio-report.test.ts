import type { DrawioImport } from '@koxora/editor-core';
import { locales, translate } from '@koxora/i18n';
import { createProject } from '@koxora/project';
import { describe, expect, it } from 'vitest';
import { drawioReportBytes, reportLimit } from './drawio-report';

function preview(): DrawioImport {
  const project = createProject(
    'Private project',
    () => crypto.randomUUID(),
    '2026-01-01T00:00:00.000Z',
  );
  project.documents[0].pages[0].title = '東京';
  return {
    project,
    reports: [
      {
        total: 1,
        changes: [],
        pageLinks: [],
        skippedLinks: 0,
        formattedLabels: 0,
        embeddedImages: 0,
        skippedImages: 0,
      },
    ],
  };
}

describe('draw.io conversion report', () => {
  it.each(Object.keys(locales))(
    'writes a localized UTF-8 report in %s even with no changes',
    (locale) => {
      const candidate = preview();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(
        drawioReportBytes(candidate, locale, 'rectangle')!,
      );
      expect(text).toMatch(/^Koxora Studio \| draw.io \| 1\n/);
      expect(text).toContain(translate(locale, 'drawio.reportHeading'));
      expect(text).toContain(translate(locale, 'drawio.rectangles'));
      expect(text).toContain('1 / 1 · "東京"');
      expect(
        text.endsWith(translate(locale, 'drawio.reportNoChanges') + '\n'),
      ).toBe(true);
      expect(text).not.toContain('Private project');
    },
  );

  it('keeps source identifiers on one line and distinguishes page settings from shapes', () => {
    const candidate = preview();
    const page = candidate.project.documents[0].pages[0];
    page.title = 'A\r\n"\u202eB\u2028C';
    const report = candidate.reports[0];
    report.changes = [
      { id: '<mxGraphModel …>', properties: ['background'] },
      { id: 'mxGraphModel', properties: ['html', 'link'], elementId: page.id },
      { id: 'a\\b\u2066', properties: ['image'] },
    ];
    report.total = report.changes.length;
    report.pageLinks.push({ id: 'https://x', pageIndex: 0 });
    const before = structuredClone(candidate);
    const text = new TextDecoder().decode(drawioReportBytes(candidate, 'en')!);
    expect(text).toContain('"A\\u{d}\\u{a}\\u{22}\\u{202e}B\\u{2028}C"');
    expect(text).toContain('"https\\u{3a}\\u{2f}\\u{2f}x" → 1');
    expect(text).toContain(
      '\n  mxGraphModel · background\n  "mxGraphModel" · html, link\n',
    );
    expect(text).toContain('"a\\u{5c}b\\u{2066}" · image');
    expect(text).not.toContain(page.id);
    expect(candidate).toEqual(before);
  });

  it('counts UTF-8 bytes and never returns a truncated last row', () => {
    const candidate = preview();
    const report = candidate.reports[0];
    report.total = 3000;
    report.changes = Array.from({ length: report.total }, (_, index) => ({
      id: String(index) + 'a'.repeat(240),
      properties: ['image'],
    }));
    expect(drawioReportBytes(candidate, 'en')!.length).toBeLessThan(
      reportLimit,
    );
    for (const row of report.changes) row.id = row.id.replaceAll('a', '漢');
    expect(drawioReportBytes(candidate, 'en')).toBeNull();
  });
});
