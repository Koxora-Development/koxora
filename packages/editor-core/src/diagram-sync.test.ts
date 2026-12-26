import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  type Page,
  type Project,
} from '@koxora/project';
import {
  compileDiagram,
  diagramSource,
  diagramView,
  type DiagramChange,
} from './diagram-source';
import type { DiagramInput } from './diagram-text';
import { StudioHistory } from './studio-history';
import { fromPlainText } from './rich-text';
import { pageCode } from './page-code';

const now = '2026-03-26T14:00:00.000Z';
const uuid = () => crypto.randomUUID();
const first = (p: Project) => p.documents[0].pages[0];
function edit(
  p: Project,
  format: DiagramInput,
  text: string,
  base: Page = first(p),
): DiagramChange {
  return {
    pageId: first(p).id,
    source: { format, text },
    title: 'Diagram',
    destination: 'current',
    remember: true,
    live: { base, group: 'field' },
  };
}

describe('source and canvas synchronization', () => {
  it.each([
    ['mmd', 'flowchart LR\n%% keep\nA[Draft] --> B[Final]'],
    [
      'dot',
      'digraph G { A [label="Draft"]; B [label="Final"]; A -> B; } // keep',
    ],
    ['md', '<!-- keep -->\n# Draft\n## Final'],
  ] as const)(
    'updates %s in both directions, preserving placement, IDs, comments and undo groups',
    async (format, text) => {
      const original = compileDiagram(
        { format, text },
        true,
        'Test',
        uuid,
        now,
      );
      const old = first(original);
      old.nodes[0].geometry.x -= 100;
      old.nodes[0].metadata.local = 'opaque';
      const h = new StudioHistory();
      expect(diagramView(original, old, format)).toEqual({ text, live: true });
      const firstEdit = h.diagram(
        original,
        edit(original, format, text.replace('Draft', 'Plan')),
        uuid,
        now,
      );
      const changed = h.diagram(
        firstEdit,
        edit(firstEdit, format, text.replace('Draft', 'Review')),
        uuid,
        now,
      );
      expect(h.status()).toEqual({ undo: 1, redo: 0 });
      expect(first(changed).nodes[0]).toEqual({
        ...old.nodes[0],
        content: { text: 'Review' },
      });
      expect(first(changed).connections).toEqual(old.connections);
      expect(() =>
        h.diagram(changed, edit(changed, format, text, old), uuid, now),
      ).toThrow();
      const drawn = h.execute(
        changed,
        changed.documents[0].id,
        old.id,
        {
          type: 'richText',
          id: old.nodes[0].id,
          value: fromPlainText('Drawn'),
        },
        now,
      );
      const saved = diagramSource(first(drawn))!;
      expect(saved.text).toContain('Drawn');
      expect(saved.text).toContain('keep');
      const reopened = await importProject(await exportProject(drawn));
      expect(diagramView(reopened, first(reopened), format)).toEqual({
        text: saved.text,
        live: true,
      });
      const undone = h.travel(
        drawn,
        original.documents[0].id,
        old.id,
        'undo',
        now,
      );
      expect(undone.documents).toEqual(changed.documents);
      const reset = h.travel(
        undone,
        original.documents[0].id,
        old.id,
        'undo',
        now,
      );
      expect(reset.documents).toEqual(original.documents);
      expect(
        h.travel(reset, original.documents[0].id, old.id, 'redo', now)
          .documents,
      ).toEqual(changed.documents);
    },
  );
  it.each(['mmd', 'dot', 'md'] as const)(
    'derives %s for hand-drawn objects and retains native formatting',
    (format) => {
      const h = new StudioHistory();
      const start = createProject('Hand drawn', uuid, now);
      const doc = start.documents[0];
      const id = uuid(),
        layerId = first(start).layers[0].id;
      const one = h.execute(
        start,
        doc.id,
        first(start).id,
        {
          type: 'insert',
          id,
          kind: 'rectangle',
          layerId,
          position: { x: 12, y: 34 },
          text: 'Draft',
        },
        now,
      );
      const project = h.execute(
        one,
        doc.id,
        first(one).id,
        { type: 'format', ids: [id], patch: { fill: '#ff0000' } },
        now,
      );
      const view = diagramView(project, first(project), format);
      expect(view.live).toBe(true);
      expect(diagramSource(first(project))).toBeNull();
      const updated = h.diagram(
        project,
        edit(project, format, view.text.replace('Draft', 'Ready')),
        uuid,
        now,
      );
      const node = first(updated).nodes[0];
      expect(node).toMatchObject({
        ...first(project).nodes[0],
        content: { text: 'Ready' },
      });
      const code = pageCode(first(updated));
      const result = h.pageCode(
        updated,
        doc.id,
        code,
        code.text.replace('Ready', 'Edited'),
        uuid,
        now,
        'json',
      );
      expect(diagramSource(first(result.project))?.text).toContain('Edited');
      expect(result.code.page).toBe(first(result.project));
    },
  );
  it('protects omitted nodes, locked layers, changes in order, and incompatible text while allowing additions', () => {
    const text = 'flowchart LR\nA --> B';
    const project = compileDiagram(
      { text, format: 'mmd' },
      true,
      'Flow',
      uuid,
      now,
    );
    const page = first(project);
    const h = new StudioHistory();
    const apply = (s: string) =>
      h.diagram(project, edit(project, 'mmd', s), uuid, now);
    expect(() => apply('flowchart LR\nA')).toThrow();
    expect(() => apply('flowchart LR\nB --> A')).toThrow();
    expect(() => apply('flowchart LR\nA -->')).toThrow();
    expect(() => apply('classDiagram\nA --> B')).toThrow();
    const more = first(apply(text + '\nB --> C'));
    expect(more.nodes.slice(0, 2)).toEqual(page.nodes);
    expect(more.connections[1].sourceId).toBe(page.nodes[1].id);
    expect(more.connections[1].targetId).toBe(more.nodes[2].id);
    page.layers[0].locked = true;
    expect(diagramView(project, page, 'mmd').live).toBe(false);
    expect(() => apply(text + '\nB --> C')).toThrow();
    expect(diagramSource(page)?.text).toBe(text);
  });
});

it('retains the connector identity and native routing on a label and marker edit', () => {
  const source = { text: 'flowchart LR\nA --> B', format: 'mmd' as const };
  const p = compileDiagram(source, true, 'Flow', uuid, now);
  const old = first(p);
  old.connections[0].waypoints = [{ x: 12, y: 14 }];
  const changed = new StudioHistory().diagram(
    p,
    edit(p, 'mmd', 'flowchart LR\nStart ---|step| B'),
    uuid,
    now,
  );
  const page = first(changed);
  expect(page.connections[0].id).toBe(old.connections[0].id);
  expect(page.connections[0].waypoints).toEqual(old.connections[0].waypoints);
  expect(page.nodes[0].id).toBe(old.nodes[0].id);
  expect(page.nodes[0].content.text).toBe('Start');
  expect(diagramSource(page)?.text).toBe('flowchart LR\nStart ---|step| B');
});

it('prevents a valid heading prefix from shifting existing native references', () => {
  const p = compileDiagram(
    { format: 'md', text: '# Roadmap\n## Plan\n## Publish' },
    true,
    'Tasks',
    uuid,
    now,
  );
  expect(() =>
    new StudioHistory().diagram(
      p,
      edit(p, 'md', '# Roadmap\n## Design\n## Plan\n## Publish'),
      uuid,
      now,
    ),
  ).toThrow();
});

it('retains identities across generated class edits and protects previous profiles', () => {
  const p = compileDiagram(
    { format: 'mmd', text: 'classDiagram\n%% Keep\nOrder --> Product' },
    true,
    'Orders',
    uuid,
    now,
  );
  const h = new StudioHistory();
  const changed = h.diagram(
    p,
    edit(p, 'mmd', 'classDiagram\n%% Keep\nInvoice --> Product'),
    uuid,
    now,
  );
  expect(first(changed).nodes[0].id).toBe(first(p).nodes[0].id);
  expect(first(changed).connections[0].id).toBe(first(p).connections[0].id);
  expect(() =>
    h.diagram(
      changed,
      edit(changed, 'mmd', 'flowchart LR\nA --> B'),
      uuid,
      now,
    ),
  ).toThrow();
});

it('protects named participants and activation identities in live sequences', () => {
  const text = 'sequenceDiagram\nA->>B: Ping';
  const p = compileDiagram({ format: 'mmd', text }, true, 'Calls', uuid, now);
  const h = new StudioHistory();
  expect(() =>
    h.diagram(p, edit(p, 'mmd', 'sequenceDiagram\nB->>A: Ping'), uuid, now),
  ).toThrow();
  expect(() =>
    h.diagram(
      p,
      edit(
        p,
        'mmd',
        'sequenceDiagram\nparticipant A\nparticipant B\nB->>A: Ping',
      ),
      uuid,
      now,
    ),
  ).toThrow();
  const next = h.diagram(
    p,
    edit(p, 'mmd', text.replace('Ping', 'Check')),
    uuid,
    now,
  );
  expect(first(next).nodes.map((n) => n.id)).toEqual(
    first(p).nodes.map((n) => n.id),
  );
  expect(first(next).connections[2].id).toBe(first(p).connections[2].id);
});
