import { describe, expect, it } from 'vitest';
import {
  CONNECTION_PORTS_FEATURE,
  createProject,
  exportProject,
  importProject,
  type Project,
} from '@koxora/project';
import { applyEdit } from './editing';
import {
  applyPageCode,
  exportPageCode,
  pageCode,
  PageCodeError,
  type PageCode,
} from './page-code';
import { readCanvas, WORKSPACE_KEY, writeCanvas } from './project-view';
import { StudioHistory } from './studio-history';
import { applyWorkbook } from './workbook';

const id = () => crypto.randomUUID();
const now = '2026-12-21T11:00:00.000Z';
const page = (p: Project) => p.documents[0].pages[0];

function fixture() {
  const empty = createProject('Manual drawing', id, now);
  const documentId = empty.documents[0].id;
  const pageId = page(empty).id;
  const project = applyEdit(
    empty,
    documentId,
    pageId,
    {
      type: 'insert',
      id: id(),
      kind: 'rectangle',
      text: 'Original',
      position: { x: 0, y: 0 },
      layerId: page(empty).layers[0].id,
    },
    now,
  );
  const original = page(project).nodes[0];
  original.metadata.imported = { note: 'Retain this note' };
  page(project).extensions['org.example.future'] = { revision: 14 };
  const base = pageCode(page(project));
  return {
    project,
    documentId,
    pageId,
    base,
    original,
    history: new StudioHistory(),
  };
}

function read(code: PageCode) {
  return JSON.parse(code.text) as {
    title: string;
    layers: { id: string; title: string }[];
    shapes: { id: string; layer: string; x: number; text: string }[];
    connections: {
      id: string;
      from: { shape: string };
      to: { shape: string };
      label: string;
    }[];
  };
}

function append(base: PageCode) {
  const source = read(base);
  const [first] = source.shapes;
  const left = {
    ...first,
    id: 'sourceBox',
    x: 200,
    width: 360,
    height: 100,
    text: 'Input',
  };
  const right = { ...first, id: 'targetBox', x: 680, text: 'Output' };
  return {
    ...source,
    title: 'New page name',
    shapes: [{ ...first, text: 'Updated' }, left, right],
    connections: [
      {
        id: 'dataFlow',
        layer: first.layer,
        from: { shape: left.id, anchor: { x: 0.25, y: 0 } },
        to: { shape: right.id },
        label: 'Data',
      },
    ],
  };
}

describe('bidirectional page code', () => {
  it('projects a hand-drawn page without leaking opaque fields or recording a formatting-only edit', () => {
    const { project, documentId, base, original, history } = fixture();
    const source = read(base);
    expect(source.shapes[0]).toMatchObject({
      id: base.names.get(original.id),
      layer: source.layers[0].id,
      text: 'Original',
      x: original.geometry.x,
    });
    expect(base.text).not.toContain('Retain this note');
    const compact = JSON.stringify(source);
    expect(
      applyPageCode(project, documentId, base, compact, id, now).next,
    ).toBe(project);
    const result = history.pageCode(
      project,
      documentId,
      base,
      compact,
      id,
      now,
      'typing',
    );
    expect(result.project).toBe(project);
    expect(result.code).toBe(base);
    expect(history.status()).toEqual({ undo: 0, redo: 0 });
  });

  it('appends two shapes and their connector in one edit and resolves aliases to persistent IDs', async () => {
    const { project, documentId, base, original } = fixture();
    const draft = append(base);
    const { next, code } = applyPageCode(
      project,
      documentId,
      base,
      JSON.stringify(draft),
      id,
      now,
    );
    const [existing, left, right] = page(next).nodes;
    const [edge] = page(next).connections;
    expect(existing).toMatchObject({
      id: original.id,
      metadata: original.metadata,
      content: { text: 'Updated' },
    });
    expect(page(next).extensions).toEqual(page(project).extensions);
    expect(page(next).title).toBe(draft.title);
    expect(edge).toMatchObject({ sourceId: left.id, targetId: right.id });
    expect(read(code)).toMatchObject(draft);
    expect(page(project).nodes).toHaveLength(1);
    expect(original.content.text).toBe('Original');
    expect(applyPageCode(next, documentId, code, code.text, id, now).next).toBe(
      next,
    );
    const reopened = await importProject(await exportProject(next));
    expect(reopened.documents).toEqual(next.documents);
    expect(JSON.stringify(reopened.documents)).not.toContain('sourceBox');
    const reloaded = read(pageCode(page(reopened)));
    expect(reloaded.connections[0]).toMatchObject({
      from: { shape: reloaded.shapes[1].id },
      to: { shape: reloaded.shapes[2].id },
    });
  });

  it('undoes and redoes grouped typing with the original connector feature requirements', () => {
    const { project, documentId, pageId, base, history } = fixture();
    const first = history.pageCode(
      project,
      documentId,
      base,
      JSON.stringify(append(base)),
      id,
      now,
      'one',
    );
    const draft = read(first.code);
    draft.connections[0].label = 'Payload';
    const last = history.pageCode(
      first.project,
      documentId,
      first.code,
      JSON.stringify(draft),
      id,
      now,
      'one',
    );
    expect(history.status()).toEqual({ undo: 1, redo: 0 });
    expect(last.project.manifest.requiredFeatures).toContain(
      CONNECTION_PORTS_FEATURE,
    );
    const undo = history.travel(last.project, documentId, pageId, 'undo', now);
    expect(undo.documents).toEqual(project.documents);
    expect(undo.manifest.requiredFeatures).toEqual(
      project.manifest.requiredFeatures,
    );
    const redo = history.travel(undo, documentId, pageId, 'redo', now);
    expect(redo.documents).toEqual(last.project.documents);
    expect(redo.manifest.requiredFeatures).toEqual(
      last.project.manifest.requiredFeatures,
    );
    expect(read(pageCode(page(redo))).connections[0].label).toBe('Payload');
  });

  it('preserves the current camera and grid when editing a draft opened before panning', () => {
    const { project, documentId, pageId, base, history } = fixture();
    const state = {
      camera: { x: 76, y: -12, zoom: 2 },
      grid: { visible: false, snap: true, spacing: 18 },
    };
    const panned = writeCanvas(project, documentId, pageId, state);
    expect(pageCode(page(panned), base)).toBe(base);
    const draft = read(base);
    draft.shapes[0].x += 20;
    const result = history.pageCode(
      panned,
      documentId,
      base,
      JSON.stringify(draft),
      id,
      now,
      'move',
    );
    expect(page(result.project).nodes[0].geometry.x).toBe(draft.shapes[0].x);
    expect(readCanvas(page(result.project))).toMatchObject(state);
    expect(
      history.travel(result.project, documentId, pageId, 'undo', now).documents,
    ).toEqual(panned.documents);
  });

  it('rejects stale code after a canvas edit or page switch and lets the editor resync', () => {
    const { project, documentId, pageId, base, original, history } = fixture();
    const draft = JSON.stringify(append(base));
    const moved = applyEdit(
      project,
      documentId,
      pageId,
      {
        type: 'move',
        ids: [original.id],
        delta: { x: 36, y: 0 },
        snap: false,
        spacing: 24,
      },
      now,
    );
    expect(() =>
      applyPageCode(moved, documentId, base, draft, id, now),
    ).toThrow('conflict');
    const current = pageCode(page(moved), base);
    expect(read(current).shapes[0]).toMatchObject({
      id: read(base).shapes[0].id,
      x: original.geometry.x + 36,
    });
    const switched = applyWorkbook(
      moved,
      { type: 'newPage', documentId, title: 'Other' },
      id,
      now,
    );
    expect(() =>
      history.pageCode(switched, documentId, current, draft, id, now, 'one'),
    ).toThrow('conflict');
    expect(history.status()).toEqual({ undo: 0, redo: 0 });
  });

  it('reports the syntax line and rejects duplicate object keys before editing', () => {
    const { project, documentId, base } = fixture();
    const apply = (text: string) =>
      applyPageCode(project, documentId, base, text, id, now);
    expect(() => apply('{\n  "title": "Plan",\n  "layers" []\n}')).toThrow(
      expect.objectContaining({ path: 'JSON', line: 3 }),
    );
    expect(() =>
      apply(base.text.replace('{', '{"title":"Duplicate",')),
    ).toThrow('JSON');
    expect(() =>
      apply(base.text.replace('"text":', '"text":"Duplicate", "text":')),
    ).toThrow('JSON');
  });

  it('rejects destructive edits, alias collisions and invalid connections atomically', () => {
    const { project, documentId, base, history } = fixture();
    const snapshot = structuredClone(project);
    const draft = append(base);
    const [first, second, third] = draft.shapes;
    const [edge] = draft.connections;
    for (const patch of [
      { pageId: id() },
      { layers: [] },
      { extra: true },
      { shapes: [] },
      { shapes: [null] },
      { shapes: [{ ...first, id: 'changed' }] },
      { shapes: [first, second, { ...third, id: second.id }] },
      { shapes: [first, { ...second, id: first.layer }, third] },
      { shapes: [first, second, { ...third, layer: 'missing' }] },
      { connections: [{ ...edge, id: second.id }] },
      { connections: [{ ...edge, to: { shape: 'missing' } }] },
      { connections: [{ ...edge, from: { shape: first.layer } }] },
      {
        connections: [
          { ...edge, from: { shape: first.id, anchor: { x: 0.1, y: 0.2 } } },
        ],
      },
    ]) {
      const text = JSON.stringify({ ...draft, ...patch });
      expect(() =>
        history.pageCode(project, documentId, base, text, id, now, 'one'),
      ).toThrow(PageCodeError);
      expect(history.status()).toEqual({ undo: 0, redo: 0 });
      expect(project).toEqual(snapshot);
    }
    const valid = history.pageCode(
      project,
      documentId,
      base,
      JSON.stringify(draft),
      id,
      now,
      'one',
    );
    expect(page(valid.project).connections).toHaveLength(1);
  });
});

it('rejects pasted code for a replaced object at the same position, including after reopening the editor', () => {
  const { project, documentId, base } = fixture();
  const replaced = structuredClone(project);
  page(replaced).nodes[0].id = id();
  const reopened = pageCode(page(replaced));
  expect(() =>
    applyPageCode(replaced, documentId, reopened, base.text, id, now),
  ).toThrow('shapes[0].id');
  const removed = structuredClone(project);
  page(removed).nodes = [];
  expect(() =>
    applyPageCode(
      removed,
      documentId,
      pageCode(page(removed)),
      base.text,
      id,
      now,
    ),
  ).toThrow('shapes[0].id');
});

describe('detached page JSON', () => {
  it('rejects import if a future workspace cannot select the appended page', () => {
    const { base, history } = fixture();
    const project = createProject('Future workspace', id, now);
    project.manifest.extensions[WORKSPACE_KEY] = { version: 2 };
    const snapshot = structuredClone(project);
    const destination = pageCode(page(project));
    expect(() =>
      history.importPage(
        project,
        project.documents[0].id,
        destination,
        base.text,
        id,
        now,
      ),
    ).toThrow(PageCodeError);
    expect(project).toEqual(snapshot);
    expect(history.status()).toEqual({ undo: 0, redo: 0 });
  });

  it('imports shapes and connectors across command batches as one undo step', () => {
    const { base, history, project, documentId } = fixture();
    const source = append(base);
    const shapes = Array.from({ length: 66 }, (_, i) => ({
      ...source.shapes[0],
      id: 'node' + i,
      x: 200 * i,
    }));
    const connections = shapes.slice(1).map((target, i) => ({
      ...source.connections[0],
      id: 'edge' + i,
      from: { shape: shapes[i].id },
      to: { shape: target.id },
    }));
    const next = history.importPage(
      project,
      documentId,
      base,
      JSON.stringify({ ...source, shapes, connections }),
      id,
      now,
    );
    const added = next.documents[0].pages[1];
    expect(added.nodes).toHaveLength(66);
    expect(added.connections).toHaveLength(65);
    expect(added.connections[64]).toMatchObject({
      sourceId: added.nodes[64].id,
      targetId: added.nodes[65].id,
    });
    expect(history.status()).toEqual({ undo: 1, redo: 0 });
    expect(
      history.travel(next, documentId, added.id, 'undo', now).documents,
    ).toEqual(project.documents);
  });

  it('only exports source that a fresh project can read back', () => {
    const { base } = fixture();
    expect(new TextDecoder().decode(exportPageCode(base, id, now))).toBe(
      base.text,
    );
    const unsupported = read(base);
    Object.assign(unsupported.shapes[0], { kind: 'unknown-device' });
    expect(() =>
      exportPageCode({ ...base, text: JSON.stringify(unsupported) }, id, now),
    ).toThrow(PageCodeError);
  });

  it('round-trips aliases, locked layer hierarchy and attachment ports without sharing identities', async () => {
    const { base } = fixture();
    const source = append(base);
    const child = {
      id: 'locked',
      title: 'Hidden sublayer',
      parent: source.layers[0].id,
      visible: false,
      locked: true,
    };
    source.layers.push(child);
    source.shapes[1].layer = child.id;
    const project = createProject('Another project', id, now);
    const doc = project.documents[0];
    const dest = pageCode(doc.pages[0]);
    const history = new StudioHistory();
    const next = history.importPage(
      project,
      doc.id,
      dest,
      JSON.stringify(source),
      id,
      now,
    );
    expect(project.documents[0].pages).toHaveLength(1);
    expect(next.documents[0].pages[0]).toEqual(doc.pages[0]);
    const added = next.documents[0].pages[1];
    expect(added.id).not.toBe(base.page.id);
    expect(added.layers[1]).toMatchObject({
      parentId: added.layers[0].id,
      visible: false,
      locked: true,
    });
    expect(added.nodes[1].layerId).toBe(added.layers[1].id);
    expect(added.connections[0]).toMatchObject({
      sourceId: added.nodes[1].id,
      targetId: added.nodes[2].id,
    });
    expect(JSON.parse(pageCode(added).text).connections[0].from.anchor).toEqual(
      { x: 0.25, y: 0 },
    );
    const restored = await importProject(await exportProject(next));
    expect(restored.documents[0].pages[1]).toEqual(added);
    const undone = history.travel(next, doc.id, added.id, 'undo', now);
    expect(undone.documents).toEqual(project.documents);
    const redone = history.travel(undone, doc.id, dest.page.id, 'redo', now);
    expect(redone.documents).toEqual(next.documents);
  });
  it('rejects broken references, duplicate names, invalid UTF-8 budgets and stale pages atomically', () => {
    const { base, project, documentId, history } = fixture();
    const source = append(base);
    const importText = (text: string) =>
      history.importPage(project, documentId, base, text, id, now);
    for (const text of [
      '{',
      base.text.replace('"title":', '"title":"x","title":'),
      '💬'.repeat(530000),
      JSON.stringify({
        ...source,
        shapes: [...source.shapes, source.shapes[0]],
      }),
      JSON.stringify({
        ...source,
        layers: [{ ...source.layers[0], parent: source.layers[0].id }],
      }),
      JSON.stringify({
        ...source,
        connections: [{ ...source.connections[0], from: { shape: 'missing' } }],
      }),
      JSON.stringify({ ...source, layers: [] }),
    ]) {
      expect(() => importText(text)).toThrow();
    }
    const changed = applyWorkbook(
      project,
      { type: 'renamePage', pageId: base.page.id, title: 'Changed' },
      id,
      now,
    );
    expect(() =>
      history.importPage(changed, documentId, base, base.text, id, now),
    ).toThrow();
    expect(history.status()).toEqual({ undo: 0, redo: 0 });
    expect(project.documents[0].pages).toEqual([base.page]);
  });
});
