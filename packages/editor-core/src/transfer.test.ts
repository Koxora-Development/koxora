import { expect, it } from 'vitest';
import {
  createProject,
  importProject,
  exportProject,
  sha256,
  synchronizeIndexes,
  type Project,
} from '@koxora/project';
import {
  applyEdit,
  applyWorkbook,
  activePageId,
  elementLink,
  writeElementLink,
  transferToProject,
  type ProjectTransfer,
} from './index';

const now = '2026-12-10T00:00:00.000Z';
const id = () => crypto.randomUUID();
const make = (name: string) => createProject(name, id, now);
const reopen = async (p: Project) => importProject(await exportProject(p));
function move(source: Project, target: Project, command: ProjectTransfer) {
  return transferToProject(
    source,
    target,
    command,
    { page: 'Blank', document: 'Empty' },
    id,
    now,
  );
}
function insert(project: Project, index = 0) {
  const doc = project.documents[0],
    page = doc.pages[index];
  return applyEdit(
    project,
    doc.id,
    page.id,
    {
      type: 'insert',
      id: id(),
      kind: 'rectangle',
      position: { x: 1, y: 2 },
      layerId: page.layers[0].id,
      text: 'Example',
    },
    now,
  );
}

it('moves a whole reopened document, retains index metadata, active page and valid archives', async () => {
  const start = make('Alpha');
  let project = applyWorkbook(
    start,
    { type: 'newPage', documentId: start.documents[0].id, title: 'Second' },
    id,
    now,
  );
  project.indexes.documents.items[0].extensions['org.example.index'] = 42;
  project = await reopen(project);
  const target = await reopen(make('Beta'));
  const doc = project.documents[0];
  const snapshot = structuredClone(project);
  const { source, destination } = move(project, target, {
    kind: 'document',
    id: doc.id,
  });
  expect(project).toEqual(snapshot);
  expect(target.documents).toHaveLength(1);
  expect((await reopen(source)).documents[0]).toMatchObject({
    title: 'Empty',
    pages: [{ title: 'Blank' }],
  });
  const received = await reopen(destination);
  expect(received.documents[1]).toEqual(doc);
  expect(activePageId(received)).toBe(doc.pages[1].id);
  expect(received.indexes.documents.items[1].extensions).toEqual({
    'org.example.index': 42,
  });
});

it('redirects incoming and outgoing links across the split including an explicit target in the other project', async () => {
  let project = insert(make('From'));
  const documentId = project.documents[0].id;
  project = insert(
    applyWorkbook(
      project,
      { type: 'newPage', documentId, title: 'Page B' },
      id,
      now,
    ),
    1,
  );
  const [a, b] = project.documents[0].pages;
  project = writeElementLink(project, a.nodes[0].id, {
    target: { type: 'page', pageId: b.id },
    actionId: id(),
  });
  project = writeElementLink(project, b.nodes[0].id, {
    target: { type: 'element', pageId: a.id, elementId: a.nodes[0].id },
    actionId: id(),
  });
  const target = insert(make('To')),
    owner = target.documents[0],
    other = owner.pages[0].nodes[0];
  const incoming = writeElementLink(target, other.id, {
    target: {
      type: 'project',
      projectId: project.manifest.projectId,
      pageId: b.id,
    },
    actionId: id(),
  });
  const { source, destination } = move(project, incoming, {
    kind: 'page',
    id: b.id,
    documentId: owner.id,
  });
  const from = await reopen(source),
    to = await reopen(destination);
  const moved = {
    state: 'ready',
    target: { type: 'project', projectId: to.manifest.projectId, pageId: b.id },
  };
  expect(elementLink(from, a.nodes[0].id)).toEqual(moved);
  expect(elementLink(to, other.id)).toEqual(moved);
  expect(elementLink(to, b.nodes[0].id)).toEqual({
    state: 'ready',
    target: {
      type: 'project',
      projectId: from.manifest.projectId,
      pageId: a.id,
      elementId: a.nodes[0].id,
    },
  });
  expect(activePageId(from)).toBe(a.id);
  expect(activePageId(to)).toBe(b.id);
});

it('copies just the required datasets, assets, inherited styles and attached action without mutating either input', async () => {
  const project = insert(make('From'));
  const doc = project.documents[0],
    page = doc.pages[0],
    node = page.nodes[0];
  const data = id(),
    field = id();
  project.datasets.push(
    {
      id: data,
      title: 'Data',
      schemaVersion: '1.0.0',
      source: {},
      fields: [
        {
          id: field,
          name: 'Input',
          type: 'number',
          nullable: false,
          extensions: {},
        },
      ],
      rows: [{ [field]: 3 }],
      extensions: {},
    },
    {
      id: id(),
      title: 'Private',
      schemaVersion: '1.0.0',
      fields: [],
      rows: [],
      source: {},
      extensions: {},
    },
  );
  node.dataBindings.push({ datasetId: data, fieldId: field });
  const bytes = new Uint8Array([2, 4, 6]),
    hash = await sha256(bytes),
    path = 'assets/' + hash,
    asset = id();
  project.assets.push({
    id: asset,
    path,
    size: bytes.length,
    mediaType: 'application/octet-stream',
    sha256: hash,
    extensions: {},
  });
  project.files[path] = bytes;
  node.assetIds.push(asset);
  const base = id(),
    style = id();
  doc.styles.push(
    { id: base, properties: {}, extensions: {} },
    { id: style, parentId: base, properties: {}, extensions: {} },
  );
  node.styleId = style;
  doc.actions.push({
    id: id(),
    targetId: node.id,
    trigger: 'hover',
    operation: 'tooltip',
    parameters: { text: 'Detail', pageId: 'external', nodeId: 'external' },
    extensions: {},
  });
  const original = await reopen(synchronizeIndexes(project)),
    target = make('To');
  const { source, destination } = move(original, target, {
    kind: 'page',
    id: page.id,
    documentId: target.documents[0].id,
  });
  const saved = await reopen(destination);
  expect(saved.datasets).toEqual([project.datasets[0]]);
  expect(saved.files[path]).toEqual(bytes);
  expect(saved.documents[0].styles).toHaveLength(2);
  expect(saved.documents[0].actions).toEqual(doc.actions);
  expect((await reopen(source)).documents[0].actions).toEqual([]);
  expect(original.documents[0].pages[0]).toEqual(page);
  expect(target.datasets).toEqual([]);
});

it('rejects duplicate identities, missing destinations and incompatible split references', () => {
  let project = insert(make('Notes'));
  const doc = project.documents[0],
    page = doc.pages[0];
  const copy = structuredClone(project);
  copy.manifest.projectId = id();
  const target = make('To');
  expect(() =>
    move(project, project, { kind: 'document', id: doc.id }),
  ).toThrow('references');
  expect(() => move(project, copy, { kind: 'document', id: doc.id })).toThrow(
    'references',
  );
  expect(() =>
    move(project, target, { kind: 'page', id: page.id, documentId: id() }),
  ).toThrow('references');
  project = insert(
    applyWorkbook(
      project,
      { type: 'newPage', documentId: doc.id, title: 'Second' },
      id,
      now,
    ),
    1,
  );
  project.documents[0].actions.push({
    id: id(),
    targetId: page.nodes[0].id,
    trigger: 'click',
    operation: 'expand',
    parameters: { nodeId: project.documents[0].pages[1].nodes[0].id },
    extensions: {},
  });
  const before = structuredClone(project);
  expect(() =>
    move(project, target, {
      kind: 'page',
      id: page.id,
      documentId: target.documents[0].id,
    }),
  ).toThrow('references');
  expect(project).toEqual(before);
});

it('adds compatibility flags only when the incoming content uses them', async () => {
  let original = insert(insert(make('Curves')));
  const doc = original.documents[0],
    page = doc.pages[0];
  const curve = 'connection-curves-v1';
  original.manifest.requiredFeatures.push(curve);
  page.connections.push({
    id: id(),
    layerId: page.layers[0].id,
    sourceId: page.nodes[0].id,
    targetId: page.nodes[1].id,
    relationType: 'flow',
    waypoints: [
      { x: 10, y: 15 },
      { x: 30, y: 20 },
    ],
    extensions: {
      'org.koxora.connection': {
        version: 1,
        routing: 'curved',
        cubicControls: true,
      },
    },
  });
  original = applyWorkbook(
    original,
    { type: 'newPage', documentId: doc.id, title: 'Blank' },
    id,
    now,
  );
  const target = make('Receiver');
  target.manifest.extensions['org.koxora.workspace'] = {
    version: 2,
    metadata: true,
  };
  const moved = (pageId: string) =>
    move(original, target, {
      kind: 'page',
      id: pageId,
      documentId: target.documents[0].id,
    });
  const blank = moved(activePageId(original));
  expect(blank.destination.manifest.requiredFeatures).toEqual(
    target.manifest.requiredFeatures,
  );
  const result = moved(page.id);
  expect(result.pageId).toBe(page.id);
  expect(
    result.destination.manifest.extensions['org.koxora.workspace'],
  ).toEqual({ version: 2, metadata: true });
  expect(
    (await reopen(result.destination)).manifest.requiredFeatures,
  ).toContain(curve);
});

it('inserts before an existing page or document and rejects an invalid position without mutation', async () => {
  const a = insert(make('A')),
    b = make('B');
  const doc = a.documents[0],
    dest = b.documents[0];
  const page = {
    kind: 'page' as const,
    id: doc.pages[0].id,
    documentId: dest.id,
  };
  for (const index of [-1, 0.5, 2, NaN])
    expect(() => move(a, b, { ...page, index })).toThrow();
  expect(a.documents[0].pages).toHaveLength(1);
  expect(b.documents[0].pages).toHaveLength(1);
  const result = move(a, b, { ...page, index: 0 });
  const reopened = await reopen(result.destination);
  expect(reopened.documents[0].pages.map((p) => p.id)).toEqual([
    page.id,
    dest.pages[0].id,
  ]);
  const moved = move(a, b, { kind: 'document', id: doc.id, index: 0 });
  expect((await reopen(moved.destination)).documents.map((d) => d.id)).toEqual([
    doc.id,
    dest.id,
  ]);
});
