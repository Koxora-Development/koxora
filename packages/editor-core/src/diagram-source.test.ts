import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  type Project,
} from '@koxora/project';
import {
  activePageId,
  canUpdateDiagram,
  compileDiagram,
  diagramSource,
  DIAGRAM_SOURCE_KEY,
  exportDiagramText,
  StudioHistory,
  type DiagramChange,
  type DiagramInput,
} from './index';

const uuid = () => crypto.randomUUID();
const now = '2026-03-26T14:00:00.000Z';
const make = (text: string, format: DiagramInput = 'mmd') =>
  compileDiagram({ text, format }, true, 'Studio', uuid, now);
const sheet = (p: Project) => p.documents[0].pages[0];
const change = (
  p: Project,
  text = 'classDiagram\nA <|-- B',
): DiagramChange => ({
  pageId: sheet(p).id,
  source: { text, format: 'mmd' },
  remember: true,
  destination: 'current',
  title: 'Result',
});
describe('live source edits', () => {
  it.each([
    ['mmd', 'classDiagram\n%% local note\nA <|-- B'],
    ['mmd', 'flowchart LR\nA --> B'],
    ['mmd', 'erDiagram\nREADER ||--o{ LOAN : owns'],
    ['md', '# A\n## B'],
    ['dot', 'digraph G { a -> b; }'],
  ] as const)(
    'keeps %s editable across a portable round trip',
    async (format, text) => {
      const p = await importProject(await exportProject(make(text, format)));
      expect(diagramSource(sheet(p))).toEqual({ format, text });
      expect(exportDiagramText(sheet(p), 'json')).not.toContain('local note');
      expect(canUpdateDiagram(p, sheet(p))).toBe(true);
      const next = new StudioHistory().diagram(p, change(p), uuid, now);
      expect(canUpdateDiagram(next, sheet(next))).toBe(true);
    },
  );
  it('updates a blank page and undoes both its source and new compatibility requirements', () => {
    const p = createProject('Test', uuid, now),
      history = new StudioHistory();
    const next = history.diagram(p, change(p), uuid, now);
    expect(sheet(next).id).toBe(sheet(p).id);
    expect(sheet(next).nodes).toHaveLength(2);
    const old = history.travel(next, '', sheet(next).id, 'undo', now);
    expect(old.manifest.requiredFeatures).toEqual(p.manifest.requiredFeatures);
    expect(sheet(old)).toEqual(sheet(p));
    const again = history.travel(old, '', sheet(old).id, 'redo', now);
    expect(sheet(again)).toEqual(sheet(next));
    const revision = history.diagram(
      again,
      change(again, 'classDiagram\nA <|-- B\nB --> C'),
      uuid,
      now,
    );
    expect(sheet(revision).nodes[0].id).toBe(sheet(again).nodes[0].id);
    expect(sheet(revision).connections[0].id).toBe(
      sheet(again).connections[0].id,
    );
    expect(canUpdateDiagram(revision, sheet(revision))).toBe(true);
  });
  it('saves a separate page after manual changes and undoes it without touching those changes', () => {
    const p = make('classDiagram\nclass Test'),
      history = new StudioHistory();
    sheet(p).nodes[0].geometry.x += 10;
    expect(canUpdateDiagram(p, sheet(p))).toBe(false);
    expect(() => history.diagram(p, change(p), uuid, now)).toThrow();
    const next = history.diagram(
      p,
      { ...change(p), destination: 'new', remember: false },
      uuid,
      now,
    );
    expect(sheet(next)).toEqual(sheet(p));
    expect(activePageId(next)).toBe(next.documents[0].pages[1].id);
    expect(diagramSource(next.documents[0].pages[1])).toBeNull();
    const undone = history.travel(next, '', activePageId(next), 'undo', now);
    expect(undone.documents).toEqual(p.documents);
  });
  it('treats a forged extension, opaque data, locked layers and existing references as protected', () => {
    const p = make('classDiagram\nclass Test'),
      page = sheet(p);
    page.layers[0].locked = true;
    expect(canUpdateDiagram(p, page)).toBe(false);
    page.layers[0].locked = false;
    p.documents[0].actions.push({
      id: uuid(),
      operation: 'navigate',
      trigger: 'click',
      targetId: page.nodes[0].id,
      parameters: {},
      extensions: {},
    });
    expect(canUpdateDiagram(p, page)).toBe(false);
    p.documents[0].actions = [];
    page.nodes[0].metadata.secret = 'keep';
    expect(canUpdateDiagram(p, page)).toBe(false);
    delete page.nodes[0].metadata.secret;
    page.extensions[DIAGRAM_SOURCE_KEY] = {
      version: 1,
      format: 'md',
      text: '# Different',
    };
    expect(canUpdateDiagram(p, page)).toBe(false);
    page.extensions[DIAGRAM_SOURCE_KEY] = {
      version: 2,
      format: 'md',
      text: '# Different',
    };
    expect(diagramSource(page)).toBeNull();
    expect(canUpdateDiagram(p, page)).toBe(false);
  });
});

it('retains the targets of external links even with repeated labels and parallel edges', () => {
  const text = 'flowchart LR\nA[Step] --> B[Step]\nA --> B';
  const p = make(text);
  const old = sheet(p);
  const update = new StudioHistory().diagram(
    p,
    change(p, text + '\n%% local'),
    uuid,
    now,
  );
  expect(sheet(update).nodes).toEqual(old.nodes);
  expect(sheet(update).connections).toEqual(old.connections);
  const renamed = new StudioHistory().diagram(
    update,
    change(update, text.replace('A[Step]', 'A[Another]')),
    uuid,
    now,
  );
  expect(sheet(renamed).nodes[0].id).toBe(old.nodes[0].id);
  expect(sheet(renamed).nodes[1].id).toBe(old.nodes[1].id);
});
