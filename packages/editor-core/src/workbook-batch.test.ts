import { it, expect } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  sha256,
  synchronizeIndexes,
  type Project,
} from '@koxora/project';
import {
  activePageId,
  applyWorkbook,
  applyWorkbookBatch,
  applyEdit,
  writeElementLink,
  elementLink,
  StudioHistory,
  type WorkbookBatch,
} from './index';

const now = '2026-12-22T14:00:00.000Z';
const id = () => crypto.randomUUID();
const make = (name: string) => createProject(name, id, now);
const reopen = async (p: Project) => importProject(await exportProject(p));

function linked() {
  let p = make('Main');
  const doc = p.documents[0];
  for (const name of ['Details', 'Extra'])
    p = applyWorkbook(
      p,
      { type: 'newPage', documentId: doc.id, title: name },
      id,
      now,
    );
  for (const page of p.documents[0].pages)
    p = applyEdit(
      p,
      doc.id,
      page.id,
      {
        type: 'insert',
        id: id(),
        kind: 'rectangle',
        layerId: page.layers[0].id,
        position: { x: 1, y: 2 },
      },
      now,
    );
  const [a, b, c] = p.documents[0].pages;
  p = writeElementLink(p, a.nodes[0].id, {
    target: { type: 'page', pageId: b.id },
    actionId: id(),
  });
  p = writeElementLink(p, b.nodes[0].id, {
    target: { type: 'element', pageId: a.id, elementId: a.nodes[0].id },
    actionId: id(),
  });
  p = writeElementLink(p, c.nodes[0].id, {
    target: { type: 'project', projectId: id(), pageId: b.id },
    actionId: id(),
  });
  return p;
}

it('duplicates all document pages with one ID map and reversible metadata, styles and previews', async () => {
  let project = linked();
  const doc = project.documents[0],
    style = id();
  doc.extensions['org.example.future'] = { opaque: [doc.id] };
  doc.styles.push({ id: style, properties: {}, extensions: {} });
  doc.pages[1].nodes[0].styleId = style;
  doc.pages[0].viewport = { x: 22, y: 12, zoom: 1.75 };
  project.indexes.documents.items[0].extensions['org.example.entry'] = 'kept';
  const previewId = id(),
    path = 'previews/' + previewId,
    data = new Uint8Array([5, 1, 1]);
  project.previews.push({
    id: previewId,
    documentId: doc.id,
    path,
    sha256: await sha256(data),
    size: data.length,
    mediaType: 'image/png',
    extensions: {},
  });
  project.files[path] = data;
  project = await reopen(synchronizeIndexes(project));
  const history = new StudioHistory();
  const next = history.workbook(
    project,
    { type: 'duplicateDocument', documentId: doc.id, title: 'Copy' },
    id,
    now,
  );
  const copied = next.documents[1];
  expect(copied.id).not.toBe(doc.id);
  expect(copied.extensions).toEqual(doc.extensions);
  expect(next.indexes.documents.items[1].extensions).toEqual(
    project.indexes.documents.items[0].extensions,
  );
  expect(copied.pages.map((p) => p.title)).toEqual(
    doc.pages.map((p) => p.title),
  );
  const [a, b, c] = copied.pages;
  expect(a.viewport).toEqual(doc.pages[0].viewport);
  expect(b.nodes[0].styleId).toBe(copied.styles[0].id);
  expect(b.nodes[0].styleId).not.toBe(style);
  expect(elementLink(next, a.nodes[0].id)).toMatchObject({
    target: { type: 'page', pageId: b.id },
  });
  expect(elementLink(next, b.nodes[0].id)).toMatchObject({
    target: { type: 'element', pageId: a.id, elementId: a.nodes[0].id },
  });
  expect(elementLink(next, c.nodes[0].id)).toEqual(
    elementLink(project, doc.pages[2].nodes[0].id),
  );
  expect((await reopen(next)).previews[1].documentId).toBe(copied.id);
  const undone = history.travel(next, copied.id, a.id, 'undo', now);
  expect((await reopen(undone)).documents).toEqual(project.documents);
  expect(undone.previews).toEqual(project.previews);
  expect(
    (
      await reopen(
        history.travel(undone, doc.id, activePageId(undone), 'redo', now),
      )
    ).documents,
  ).toEqual(next.documents);
});

it.each(['duplicate', 'paste'] as const)(
  '%s only remaps action parameters defined as references by their operation',
  async (operation) => {
    const source = linked();
    const doc = source.documents[0];
    const [a, b] = doc.pages;
    const action = { targetId: a.nodes[0].id, extensions: {} };
    const tooltip = { text: 'Info', pageId: 'external', nodeId: b.nodes[0].id };
    doc.actions = [
      {
        ...action,
        id: id(),
        trigger: 'hover',
        operation: 'tooltip',
        parameters: tooltip,
      },
      {
        ...action,
        id: id(),
        trigger: 'click',
        operation: 'navigate',
        parameters: { pageId: b.id, nodeId: 'external' },
      },
      {
        ...action,
        id: id(),
        trigger: 'focus',
        operation: 'expand',
        parameters: { pageId: a.id, nodeId: b.nodes[0].id },
      },
    ];
    const next = await reopen(
      applyWorkbookBatch(
        source,
        { kind: 'document', operation, items: [{ id: doc.id }] },
        id,
        now,
        operation === 'paste' ? make('Destination') : source,
      ),
    );
    const copy = next.documents[1];
    const target = copy.pages[1];
    expect(copy.actions.map((a) => a.parameters)).toEqual([
      tooltip,
      { pageId: target.id, nodeId: 'external' },
      { pageId: a.id, nodeId: target.nodes[0].id },
    ]);
  },
);

it('copies a selection into an exact gap, keeps local links and rebinds outgoing links without touching either source', async () => {
  const project = linked(),
    dest = make('Destination');
  const [a, b] = project.documents[0].pages;
  const snapshot = structuredClone(project);
  const command: WorkbookBatch = {
    kind: 'page',
    operation: 'paste',
    documentId: dest.documents[0].id,
    index: 0,
    items: [{ id: a.id }, { id: b.id }],
  };
  const next = await reopen(
    applyWorkbookBatch(project, command, id, now, dest),
  );
  const [copy, second, last] = next.documents[0].pages;
  expect(last.title).toBe('Destination');
  expect(copy.id).not.toBe(a.id);
  expect(elementLink(next, copy.nodes[0].id)).toMatchObject({
    target: { type: 'page', pageId: second.id },
  });
  const alone = applyWorkbookBatch(
    project,
    { ...command, items: [{ id: a.id }] },
    id,
    now,
    dest,
  );
  expect(
    elementLink(alone, alone.documents[0].pages[0].nodes[0].id),
  ).toMatchObject({
    target: {
      type: 'project',
      projectId: project.manifest.projectId,
      pageId: b.id,
    },
  });
  expect(project).toEqual(snapshot);
  expect(dest.documents[0].pages).toHaveLength(1);
});

it('protects links, locks, stale items and minimum structure and groups batch edits into one undo step', async () => {
  const project = linked(),
    doc = project.documents[0];
  const [a, b, c] = doc.pages;
  const items = [a, b].map((p) => ({ id: p.id, title: 'Edited ' + p.title }));
  const batch: WorkbookBatch = { kind: 'page', operation: 'delete', items };
  for (const ids of [[a], [b], [a, b, c], [a, a], [{ id: id() }]]) {
    expect(() =>
      applyWorkbookBatch(project, { ...batch, items: ids }, id, now),
    ).toThrow();
  }
  a.layers[0].locked = true;
  expect(() => applyWorkbookBatch(project, batch, id, now)).toThrow(
    'references',
  );
  a.layers[0].locked = false;
  const history = new StudioHistory();
  const next = history.workbook(
    project,
    { type: 'batch', batch: { ...batch, operation: 'rename' } },
    id,
    now,
  );
  expect(next.documents[0].pages.map((p) => p.title)).toEqual([
    'Edited Main',
    'Edited Details',
    'Extra',
  ]);
  const deleted = history.workbook(next, { type: 'batch', batch }, id, now);
  expect((await reopen(deleted)).documents[0].pages.map((p) => p.id)).toEqual([
    c.id,
  ]);
  expect(history.travel(deleted, doc.id, c.id, 'undo', now).documents).toEqual(
    next.documents,
  );
  expect(history.travel(next, doc.id, c.id, 'undo', now).documents).toEqual(
    project.documents,
  );
});

it('cross-project paste copies referenced datasets, styles and assets and restores all memberships with Undo', async () => {
  const original = linked();
  const doc = original.documents[0],
    page = doc.pages[0],
    node = page.nodes[0];
  const dataset = id(),
    field = id(),
    asset = id(),
    style = id();
  original.datasets.push({
    id: dataset,
    title: 'Data',
    schemaVersion: '1.0.0',
    source: {},
    extensions: {},
    fields: [
      { id: field, name: 'N', type: 'number', nullable: false, extensions: {} },
    ],
    rows: [{ [field]: 3 }],
  });
  node.dataBindings.push({ datasetId: dataset, fieldId: field });
  doc.styles.push({
    id: style,
    properties: {},
    extensions: { 'org.example.example': 42 },
  });
  node.styleId = style;
  const bytes = new Uint8Array([5, 2, 6]);
  const hash = await sha256(bytes),
    path = 'assets/' + hash;
  original.assets.push({
    id: asset,
    path,
    size: bytes.length,
    mediaType: 'application/octet-stream',
    sha256: hash,
    extensions: {},
  });
  original.files[path] = bytes;
  node.assetIds.push(asset);
  const source = await reopen(synchronizeIndexes(original)),
    target = await reopen(make('Target'));
  const history = new StudioHistory(),
    owner = target.documents[0];
  const batch: WorkbookBatch = {
    kind: 'page',
    operation: 'paste',
    documentId: owner.id,
    items: [{ id: page.id }],
  };
  const pasted = history.workbook(
    target,
    { type: 'batch', source, batch },
    id,
    now,
  );
  const saved = await reopen(pasted);
  expect(saved.datasets).toEqual(source.datasets);
  expect(saved.assets).toEqual(source.assets);
  expect(saved.files[path]).toEqual(bytes);
  expect(saved.documents[0].styles).toEqual(doc.styles);
  const undone = history.travel(
    pasted,
    owner.id,
    activePageId(pasted),
    'undo',
    now,
  );
  expect((await reopen(undone)).documents).toEqual(target.documents);
  expect(undone.assets).toEqual([]);
  expect(undone.datasets).toEqual([]);
  expect(undone.files).toEqual(target.files);
  const redone = history.travel(
    undone,
    owner.id,
    activePageId(undone),
    'redo',
    now,
  );
  expect((await reopen(redone)).documents).toEqual(saved.documents);
  const conflict = structuredClone(redone);
  conflict.datasets[0].rows[0][field] = 42;
  expect(() => applyWorkbookBatch(source, batch, id, now, conflict)).toThrow(
    'references',
  );
  expect(conflict.datasets[0].rows[0][field]).toBe(42);
});

it('remaps explicit self-project links but keeps links to other projects with matching IDs', () => {
  const source = linked(),
    doc = source.documents[0],
    [a, b, c] = doc.pages;
  const local = writeElementLink(source, a.nodes[0].id, {
    target: {
      type: 'project',
      projectId: source.manifest.projectId,
      pageId: b.id,
      elementId: b.nodes[0].id,
    },
    actionId: id(),
  });
  const destination = make('Other');
  const pasted = applyWorkbookBatch(
    local,
    { kind: 'document', operation: 'paste', items: [{ id: doc.id }] },
    id,
    now,
    destination,
  );
  const [first, second, third] = pasted.documents[1].pages;
  expect(elementLink(pasted, first.nodes[0].id)).toMatchObject({
    target: {
      type: 'project',
      projectId: destination.manifest.projectId,
      pageId: second.id,
      elementId: second.nodes[0].id,
    },
  });
  expect(elementLink(pasted, third.nodes[0].id)).toEqual(
    elementLink(source, c.nodes[0].id),
  );
});

it('replaces only an emptied source document and preserves the moved page across export', async () => {
  const before = applyWorkbook(
    make('Main'),
    { type: 'newDocument', title: 'Second' },
    id,
    now,
  );
  const [first, second] = before.documents;
  const page = first.pages[0];
  const move: WorkbookBatch = {
    operation: 'move',
    kind: 'page',
    items: [{ id: page.id }],
    documentId: second.id,
    index: 0,
  };
  expect(() => applyWorkbookBatch(before, move, id, now)).toThrow();
  const next = await reopen(
    applyWorkbookBatch(before, { ...move, blankPageTitle: 'Page 1' }, id, now),
  );
  const placeholder = next.documents[0].pages;
  expect(placeholder).toHaveLength(1);
  expect(placeholder[0]).toMatchObject({
    title: 'Page 1',
    nodes: [],
    connections: [],
  });
  expect(placeholder[0].id).not.toBe(page.id);
  expect(next.documents[1].pages.map((p) => p.id)).toEqual([
    page.id,
    second.pages[0].id,
  ]);
  expect(before.documents[0].pages).toEqual([page]);
});
