import { describe, expect, it } from 'vitest';
import { createProject } from '@koxora/project';
import {
  activePageId,
  assistantPlans,
  assistantProject,
  assistantScope,
} from '@koxora/editor-core';
import { mentionedTitles } from './ai-project-scope';

const uuid = () => crypto.randomUUID();
const now = '2026-06-05T00:00:00.000Z';

function fixture() {
  const project = assistantProject(
    {
      op: 'createProject',
      title: 'Release',
      documents: [
        {
          title: 'Roadmap',
          pages: [
            {
              title: 'Flow',
              format: 'mmd',
              text: 'flowchart LR\nA[Draft] --> B[Publish]',
            },
            { title: 'Dates', format: 'md', text: '# December' },
          ],
        },
        {
          title: 'Archive',
          pages: [{ title: 'Previous', format: 'md', text: '# November' }],
        },
      ],
    },
    uuid,
    now,
  );
  const active = createProject('Active', uuid, now);
  const selection = [
    {
      project,
      pages: project.documents.flatMap((d) => d.pages.map((p) => p.id)),
    },
    { project: active, pages: [activePageId(active)] },
  ];
  return { project, active, selection };
}

describe('project context under a standing grant', () => {
  it('matches complete literal names across scripts and ignores partial words', () => {
    expect(
      mentionedTitles(
        ['Café', 'Нова', 'WLAN', 'Room 2', 'Beta', 'Fix', 'Test', '[x].*', ''],
        'Tested Caféteria CAFE\u0301 „нова“ Campus-WLAN Room 24 𐐀Beta Fix_v1 Test [x].*',
      ),
    ).toEqual(['Café', 'Нова', 'Test', '[x].*']);
    expect(mentionedTitles(['X', 'Y', 'Z'], '𐐀X Y𐐀 🏠Z🏠')).toEqual(['Z']);
  });

  it('preserves grants and page keys while withholding inactive shape data and rejecting guessed aliases', () => {
    const { project, active, selection } = fixture();
    const scope = assistantScope(selection, active, new Set());
    expect(scope.activePage).toBe('p4');
    expect(scope.payload).not.toMatch(
      /Draft|Publish|December|November|[a-f0-9]{8}-/,
    );
    expect(JSON.parse(scope.payload).pages).toMatchObject([
      {
        page: 'p1',
        title: 'Flow',
        overview: true,
        wholeDocument: true,
        wholeProject: true,
      },
      { page: 'p2', title: 'Dates', overview: true },
      { page: 'p3', title: 'Previous', overview: true },
      { page: 'p4', active: true, shapes: [], connections: [] },
    ]);
    const rename = { op: 'renameProject', page: 'p1', title: 'Launch' };
    const label = { op: 'label', page: 'p1', id: 'n1', text: 'Revised' };
    expect(() => assistantPlans(scope, [rename, label], uuid, now)).toThrow();
    expect(project.manifest.title).toBe('Release');
    const [renamed, changed] = assistantPlans(
      scope,
      [rename, { op: 'newPage', page: 'p4', title: 'Extra' }],
      uuid,
      now,
    );
    expect(renamed.after.manifest.title).toBe('Launch');
    expect(changed.after.documents[0].pages[1].title).toBe('Extra');
    const named = assistantScope(selection, active, new Set(['Flow']));
    expect(assistantPlans(named, [label], uuid, now)[0].before).toBe(project);
  });

  it('expands named pages and documents only within the selection and preserves explicit snapshots', () => {
    const { project, active, selection } = fixture();
    const detailed = assistantScope(selection, active);
    expect(detailed.payload).toContain('November');
    expect(
      assistantScope(selection, active, new Set(['Release'])).payload,
    ).toBe(detailed.payload);
    const doc = assistantScope(selection, active, new Set(['Roadmap']));
    expect(doc.payload).toMatch(/Draft.*Publish.*December/);
    expect(doc.payload).not.toContain('November');
    const one = assistantScope(
      [{ project, pages: [selection[0].pages[0]] }],
      active,
      new Set(['Release']),
    );
    expect(one.payload).not.toMatch(/December|November/);
    expect(JSON.parse(one.payload).pages).toMatchObject([
      {
        page: 'p1',
        wholeDocument: false,
        wholeProject: false,
        connections: [{ from: 'n1', to: 'n2' }],
      },
    ]);
    expect(one.activePage).toBeUndefined();
  });

  it('counts titles-only pages against the same page and byte limits', () => {
    const project = createProject('Example', uuid, now);
    const doc = project.documents[0];
    const makeScope = () =>
      assistantScope(
        [{ project, pages: doc.pages.map((page) => page.id) }],
        null,
        new Set(),
      );
    const page = doc.pages[0];
    doc.pages = Array.from({ length: 64 }, () => ({ ...page, id: uuid() }));
    expect(makeScope().targets.size).toBe(64);
    doc.pages.push({ ...page, id: uuid() });
    expect(() => makeScope()).toThrow();
    doc.pages.pop();
    project.manifest.title = 'ü'.repeat(2048);
    expect(() => makeScope()).toThrow();
  });
});
