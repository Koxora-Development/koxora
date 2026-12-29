import { expect, it } from 'vitest';
import {
  ARTWORK_FEATURE,
  ARTWORK_KEY,
  MANAGED_ARTWORK_KEY,
  VECTOR_MEDIA_TYPE,
  createProject,
  exportProject,
  importProject,
  parseProject,
  serializeProject,
  synchronizeIndexes,
  validateProject,
  readArtwork,
  type Project,
} from '@koxora/project';
import {
  StudioHistory,
  buildScene,
  transferToProject,
  transformScene,
  connectionPortsForNode,
  anchorPoint,
  applyEdit,
  DEFAULT_CONNECTION,
} from './index';

const now = '2026-12-10T00:00:00.000Z';
const id = () => crypto.randomUUID();
const make = () => createProject('Examples', id, now);
const reopen = async (p: Project) => importProject(await exportProject(p));
const vector = (
  attributes = { d: 'M0 0 L40 0 L20 20Z', fill: '#03a', stroke: 'none' },
  tag = 'path',
) =>
  new TextEncoder().encode(
    JSON.stringify({ viewBox: [0, 0, 40, 20], parts: [{ tag, attributes }] }),
  );
const png = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgXXUCAAIvAXg+IvXIAAAAAElFTkSuQmCC',
    'base64',
  ),
);
function insert(
  project: Project,
  history: StudioHistory,
  bytes = vector(),
  canCommit?: () => boolean,
) {
  const doc = project.documents[0];
  const page = doc.pages[0];
  return history.insertArtwork(
    project,
    doc.id,
    page.id,
    {
      id: id(),
      assetId: id(),
      layerId: page.layers[0].id,
      position: { x: 100, y: 120 },
      bytes,
      mediaType: bytes === png ? 'image/png' : VECTOR_MEDIA_TYPE,
    },
    now,
    canCommit,
  );
}

it('keeps new artwork and its node in one bounded operation, reusing identical assets', async () => {
  const project = make();
  const doc = project.documents[0];
  const page = doc.pages[0];
  const history = new StudioHistory();
  const original = vector();
  const first = await insert(project, history, original);
  original.fill(0);
  expect(project.assets).toHaveLength(0);
  const items = await insert(first, history);
  expect(items.assets).toHaveLength(1);
  expect(items.documents[0].pages[0].nodes).toHaveLength(2);
  expect(items.documents[0].pages[0].nodes[0].geometry).toMatchObject({
    x: 10,
    y: 75,
    width: 180,
    height: 90,
  });
  const travel = (p: Project, direction: 'undo' | 'redo') =>
    history.travel(p, doc.id, page.id, direction, now);
  const one = travel(items, 'undo');
  expect(one.assets).toHaveLength(1);
  const none = travel(one, 'undo');
  expect(none.files).toEqual({});
  expect(none.assets).toEqual([]);
  expect(none.indexes.assets.items).toEqual([]);
  expect(none.manifest.requiredFeatures).toEqual(
    project.manifest.requiredFeatures,
  );
  const restored = await reopen(travel(travel(none, 'redo'), 'redo'));
  expect(restored.documents).toEqual(items.documents);
  expect(restored.files[restored.assets[0].path]).toEqual(vector());
  expect(restored.manifest.requiredFeatures).toContain(ARTWORK_FEATURE);
});

function expectCollected(saved: Project) {
  expect(saved.assets).toEqual([]);
  expect(saved.indexes.assets.items).toEqual([]);
  expect(saved.files).toEqual({});
  expect(
    Object.keys(saved.manifest.resources).filter(
      (path) => path.startsWith('assets/') && path !== 'assets/index.json',
    ),
  ).toEqual([]);
}

it('stages all draw.io pages and their artwork as one reversible save', async () => {
  const before = make();
  const doc = before.documents[0];
  const imported = await insert(
    await insert(make(), new StudioHistory(), png),
    new StudioHistory(),
  );
  const history = new StudioHistory();
  const staged = history.preparePageImport(before, doc.id, imported);
  expect(history.status()).toEqual({ undo: 0, redo: 0 });
  expectCollected(before);
  expect(staged.project.assets).toHaveLength(2);
  expect(staged.project.manifest.requiredFeatures).toContain(ARTWORK_FEATURE);
  const saved = await reopen(staged.project);
  expect(saved.documents[0].pages[1]).toEqual(imported.documents[0].pages[0]);
  expect(saved.files).toEqual(imported.files);
  staged.commit();
  const undone = history.travel(
    staged.project,
    doc.id,
    doc.pages[0].id,
    'undo',
    now,
  );
  expectCollected(undone);
  expect(undone.manifest.requiredFeatures).toEqual(
    before.manifest.requiredFeatures,
  );
  expect(undone.documents).toEqual(before.documents);
  const redone = await reopen(
    history.travel(undone, doc.id, doc.pages[0].id, 'redo', now),
  );
  expect(redone.documents).toEqual(saved.documents);
  expect(redone.assets).toEqual(saved.assets);
  expect(redone.files).toEqual(saved.files);
});

it('reuses destination-owned artwork and leaves the source preview unchanged', async () => {
  const original = await insert(make(), new StudioHistory(), png);
  original.assets[0].extensions = { 'example.owner': 'keep' };
  const before = await reopen(synchronizeIndexes(original));
  const source = await insert(
    await insert(make(), new StudioHistory(), png),
    new StudioHistory(),
  );
  const copy = structuredClone(source);
  const doc = before.documents[0];
  const history = new StudioHistory();
  const staged = history.preparePageImport(before, doc.id, source);
  const added = staged.project.documents[0].pages[1].nodes;
  expect(added[0].assetIds).toEqual([before.assets[0].id]);
  expect(added[1].assetIds).toEqual([source.assets[1].id]);
  expect(staged.project.assets).toHaveLength(2);
  expect((await reopen(staged.project)).assets[0]).toEqual(before.assets[0]);
  expect(source).toEqual(copy);
  staged.commit();
  const undone = history.travel(
    staged.project,
    doc.id,
    doc.pages[0].id,
    'undo',
    now,
  );
  expect(undone.assets).toEqual(before.assets);
  expect(undone.indexes.assets).toEqual(before.indexes.assets);
  expect(undone.files).toEqual(before.files);
  expect(undone.manifest.requiredFeatures).toEqual(
    before.manifest.requiredFeatures,
  );
  const restored = await reopen(
    history.travel(undone, doc.id, doc.pages[0].id, 'redo', now),
  );
  expect(restored.assets).toHaveLength(2);
  expect(restored.documents).toEqual(staged.project.documents);
  expect(source).toEqual(copy);
});

it('refuses unrelated assets, collisions and over-budget imports before recording history', async () => {
  const before = await insert(make(), new StudioHistory(), png);
  const doc = before.documents[0];
  const history = new StudioHistory();
  const stage = (source: Project) =>
    history.preparePageImport(before, doc.id, source);
  const unused = await insert(make(), new StudioHistory());
  unused.documents[0].pages[0].nodes = [];
  expect(() => stage(unused)).toThrow();
  const unmanaged = await insert(make(), new StudioHistory());
  delete unmanaged.assets[0].extensions[MANAGED_ARTWORK_KEY];
  expect(() => stage(unmanaged)).toThrow();
  const collision = await insert(make(), new StudioHistory());
  const other = await insert(make(), new StudioHistory());
  const key = collision.assets[0].path;
  collision.files[key] = vector({
    d: 'M0 0 L40 0 L20 20Z',
    fill: '#fff',
    stroke: 'none',
  });
  validateProject(collision);
  expect(() =>
    history.preparePageImport(other, other.documents[0].id, collision),
  ).toThrow(/conflict/);
  const data = await insert(make(), new StudioHistory());
  const tiny = new StudioHistory(100, 8);
  expect(() => tiny.preparePageImport(before, doc.id, data)).toThrow(
    /historyLimit/,
  );
  expect(tiny.status()).toEqual({ undo: 0, redo: 0 });
  expect(history.status()).toEqual({ undo: 0, redo: 0 });
  expect(before.documents[0].pages).toHaveLength(1);
  expect(other.files[key]).toEqual(vector());
  expect(before.files[before.assets[0].path]).toEqual(png);
});

it('omits deleted artwork from new snapshots and portable files while keeping undo and redo usable', async () => {
  const history = new StudioHistory();
  const initial = await insert(make(), history, png);
  const loaded = await reopen(await insert(initial, history, png));
  const [asset] = loaded.assets;
  expect(asset.extensions).toEqual({ [MANAGED_ARTWORK_KEY]: 1 });
  const doc = loaded.documents[0];
  const page = doc.pages[0];
  const remove = (p: Project, index: number) =>
    history.execute(
      p,
      doc.id,
      page.id,
      { type: 'delete', ids: [page.nodes[index].id] },
      now,
    );
  const single = remove(loaded, 0);
  expect((await reopen(single)).files[asset.path]).toEqual(png);
  const deleted = remove(single, 1);
  expectCollected(await reopen(deleted));
  const saved = await parseProject(await serializeProject(deleted));
  expectCollected(saved);
  expect(await exportProject(saved)).toEqual(await exportProject(deleted));
  expect(deleted.files[asset.path]).toEqual(png);
  expect(deleted.indexes.assets.items).toEqual(loaded.indexes.assets.items);
  const restored = history.travel(deleted, doc.id, page.id, 'undo', now);
  expect((await reopen(restored)).files[asset.path]).toEqual(png);
  expectCollected(
    await reopen(history.travel(restored, doc.id, page.id, 'redo', now)),
  );
});

it('collects artwork after deleting the page that contained its last reference', async () => {
  const history = new StudioHistory();
  const initial = await insert(make(), history);
  const doc = initial.documents[0];
  const pageId = doc.pages[0].id;
  const two = history.workbook(
    initial,
    { type: 'newPage', documentId: doc.id, title: 'Blank' },
    id,
    now,
  );
  const deleted = history.workbook(
    two,
    { type: 'deletePage', pageId },
    id,
    now,
  );
  expectCollected(await reopen(deleted));
  const restored = history.travel(deleted, doc.id, pageId, 'undo', now);
  expect((await reopen(restored)).files).toEqual(initial.files);
  expectCollected(
    await reopen(history.travel(restored, doc.id, pageId, 'redo', now)),
  );
});

it('keeps a shared image in both projects after moving one copy of its page', async () => {
  const history = new StudioHistory();
  const initial = await insert(make(), history, png);
  const pageId = initial.documents[0].pages[0].id;
  const two = history.workbook(
    initial,
    { type: 'duplicatePage', pageId, title: 'Copy' },
    id,
    now,
  );
  const target = make();
  const { source, destination } = transferToProject(
    await reopen(two),
    target,
    { kind: 'page', id: pageId, documentId: target.documents[0].id },
    { page: 'Blank', document: 'Empty' },
    id,
    now,
  );
  for (const project of [source, destination]) {
    const saved = await reopen(project);
    expect(saved.files).toEqual(initial.files);
    expect(saved.assets).toEqual(initial.assets);
  }
});

it('does not claim reused attachments or remove opaque project files', async () => {
  const p = await insert(make(), new StudioHistory(), png);
  p.assets[0].extensions = {};
  p.documents[0].pages[0].nodes = [];
  p.files['extensions/org.example/opaque.bin'] = Uint8Array.of(42);
  const original = await reopen(p);
  const reused = await insert(original, new StudioHistory(), png);
  expect(reused.assets).toEqual(original.assets);
  reused.documents[0].pages[0].nodes = [];
  const saved = await reopen(reused);
  expect(saved.assets).toEqual(original.assets);
  expect(saved.files).toEqual(original.files);
});

it.each(['template', 'domain', 'alias', 'metadata', 'resource', 'extension'])(
  'preserves managed artwork with an additional %s reference or metadata',
  async (kind) => {
    const fresh = await insert(make(), new StudioHistory(), png);
    const p = kind === 'resource' ? await reopen(fresh) : fresh;
    const [asset] = p.assets;
    const [doc] = p.documents;
    if (kind === 'template') {
      p.documents = make().documents;
      p.templates.push({
        id: id(),
        schemaVersion: '1.0.0',
        title: 'Picture',
        document: doc,
        extensions: {},
      });
    } else {
      doc.pages[0].nodes = [];
      if (kind === 'domain')
        doc.domainModels.push({
          namespace: 'org.example.model',
          schemaVersion: '1.0.0',
          required: false,
          data: {},
          references: [asset.id],
          extensions: {},
        });
      if (kind === 'alias')
        p.assets.push({ ...asset, id: id(), extensions: {} });
      if (kind === 'metadata') asset.license = 'Required attribution';
      if (kind === 'resource')
        p.manifest.resources[asset.path].extensions['org.example.metadata'] =
          true;
      if (kind === 'extension')
        doc.extensions['org.example.custom'] = { picture: asset.id };
    }
    const restored = await reopen(synchronizeIndexes(p));
    expect(restored.files).toEqual(p.files);
    expect(restored.assets).toEqual(p.assets);
  },
);

it.each(['document', 'page'] as const)(
  'moves a %s with local raster and vector assets between reopened projects',
  async (kind) => {
    const history = new StudioHistory();
    const project = await reopen(
      await insert(await insert(make(), history), history, png),
    );
    const target = await reopen(make());
    const doc = project.documents[0];
    const page = doc.pages[0];
    const { source, destination } = transferToProject(
      project,
      target,
      kind === 'document'
        ? { kind, id: doc.id }
        : { kind, id: page.id, documentId: target.documents[0].id },
      { page: 'Blank', document: 'Empty' },
      id,
      now,
    );
    expectCollected(await reopen(source));
    const received = await reopen(destination);
    const moved = received.documents
      .flatMap((d) => d.pages)
      .find((p) => p.id === page.id)!;
    const scene = buildScene(moved, [], [], received);
    expect(scene.nodes[0]).toMatchObject({
      editable: true,
      artwork: { type: 'vector', viewBox: [0, 0, 40, 20] },
    });
    expect(scene.nodes[1]).toMatchObject({
      editable: true,
      artwork: {
        type: 'png',
        url: expect.stringMatching(/^data:image\/png;base64,/),
      },
    });
    expect(received.manifest.requiredFeatures).toContain(ARTWORK_FEATURE);
    expect(received.assets).toEqual(project.assets);
    for (const asset of received.assets)
      expect(received.files[asset.path]).toEqual(project.files[asset.path]);
  },
);

it('refuses stale, oversized and malformed operations without history or mutation', async () => {
  const history = new StudioHistory();
  const project = make();
  await expect(
    insert(project, history, vector(), () => false),
  ).rejects.toMatchObject({ code: 'conflict' });
  await expect(
    insert(project, history, new Uint8Array(131073)),
  ).rejects.toMatchObject({ code: 'tooLarge' });
  await expect(
    insert(project, new StudioHistory(10, 10)),
  ).rejects.toMatchObject({ code: 'historyLimit' });
  await expect(
    insert(project, history, vector(undefined, 'script')),
  ).rejects.toMatchObject({ code: 'invalid' });
  expect(history.status()).toEqual({ undo: 0, redo: 0 });
  expect(project.assets).toHaveLength(0);
});

it('rejects forged artwork settings without interpreting generic opaque project attachments', async () => {
  const project = await insert(make(), new StudioHistory());
  const asset = project.assets[0];
  const profile = project.documents[0].pages[0].nodes[0].extensions;
  project.manifest.requiredFeatures = project.manifest.requiredFeatures.filter(
    (key) => key !== ARTWORK_FEATURE,
  );
  expect(() => validateProject(project)).toThrow(/feature/);
  project.manifest.requiredFeatures.push(ARTWORK_FEATURE);
  for (const changed of [
    { onload: 'alert(1)' },
    { href: 'https://example.invalid' },
    { fill: 'url(#x)' },
    { d: 'M0 0 L1e900 0' },
  ]) {
    const bytes = vector({
      d: 'M0 0 L1 0',
      fill: '#fff',
      stroke: 'none',
      ...changed,
    });
    project.files[asset.path] = bytes;
    asset.size = bytes.length;
    expect(() => validateProject(project)).toThrow(/attribute/);
  }
  asset.mediaType = 'image/svg+xml';
  expect(() => validateProject(project)).toThrow(/mediaType/);
  delete profile[ARTWORK_KEY];
  expect(() => validateProject(project)).not.toThrow();
  expect(
    buildScene(project.documents[0].pages[0], [], [], project).nodes[0].artwork,
  ).toBeUndefined();
});

it('rejects spoofed raster types, oversize dimensions and trailing PNG data', () => {
  const huge = png.slice();
  new DataView(huge.buffer).setUint32(16, 8192);
  expect(() => readArtwork('image/png', huge)).toThrow(/dimensions/);
  expect(() => readArtwork('image/png', new Uint8Array([...png, 1]))).toThrow(
    /pngEnd/,
  );
  expect(() => readArtwork('image/png', vector())).toThrow(/pngHeader/);
});

it('keeps normalized SVG ports on the drawing through a native round trip and a live transform', async () => {
  const project = await insert(make(), new StudioHistory());
  const doc = project.documents[0],
    page = doc.pages[0];
  const source = page.nodes[0];
  const saved = await reopen(
    applyEdit(
      project,
      doc.id,
      page.id,
      {
        type: 'connect',
        id: id(),
        layerId: source.layerId,
        sourceId: source.id,
        targetPoint: { x: 400, y: 120 },
        options: { ...DEFAULT_CONNECTION, sourceAnchor: { x: 1, y: 0.5 } },
      },
      now,
    ),
  );
  const loaded = saved.documents[0].pages[0];
  const scene = buildScene(loaded, [], [], saved);
  const node = scene.nodes[0];
  // The downward triangle's east side is halfway to the frame at mid-height.
  expect(scene.connections[0].points[0]).toEqual({ x: 145, y: 120 });
  expect(anchorPoint(node, { x: 400, y: 120 })).toEqual({ x: 145, y: 120 });
  const ports = connectionPortsForNode(node);
  expect(ports.length).toBeGreaterThan(4);
  for (const {
    point: { x, y },
  } of ports) {
    expect(
      Math.min(Math.abs(y - 75), Math.abs(y + Math.abs(x - 100) - 165)),
    ).toBeLessThan(1e-5);
  }
  const moved = transformScene(scene, loaded, {
    [node.id]: {
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      rotation: 90,
      flipX: true,
    },
  });
  const point = moved.connections[0].points[0];
  expect(point.x).toBeCloseTo(200);
  expect(point.y).toBeCloseTo(-50);
  expect(
    connectionPortsForNode(moved.nodes[0]).map((p) => p.point),
  ).toContainEqual(point);
});

it('retains rectangular image ports and ignores arbitrary project fields named artwork', async () => {
  const project = await insert(make(), new StudioHistory(), png);
  const page = project.documents[0].pages[0];
  const node = buildScene(page, [], [], project).nodes[0];
  const raw = { ...page.nodes[0], artwork: { type: 'vector', parts: null } };
  const east = { x: node.geometry.x + node.geometry.width, y: 120 };
  expect(anchorPoint(node, { x: 400, y: 120 }).x).toBeCloseTo(east.x);
  expect(
    anchorPoint(raw as (typeof page.nodes)[number], { x: 400, y: 120 }).x,
  ).toBeCloseTo(east.x);
});
