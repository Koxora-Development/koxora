import { test, expect } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  networkDevice,
} from '@koxora/project';
import {
  applyEdit,
  applyPageCode,
  buildScene,
  previewNetwork,
  StudioHistory,
  pageCode,
  readConnection,
} from './index';
import {
  campusNetwork,
  networkPage,
  networkTime,
} from '../../../tests/fixtures/network';

test('ordinary shapes with device profiles participate in layout while unmarked and pinned shapes stay put', () => {
  const id = () => crypto.randomUUID();
  const project = createProject('Imported', id, networkTime);
  const base = pageCode(networkPage(project));
  const input = JSON.parse(base.text);
  input.shapes = ['lan', 'wan', 'label', 'cabinet'].map((name, i) => ({
    id: name,
    layer: input.layers[0].id,
    kind: 'rectangle',
    text: name,
    x: i < 2 ? 0 : i * 400,
    y: 0,
    width: 120,
    height: 80,
    rotation: 0,
    network:
      name === 'label'
        ? undefined
        : {
            version: 1,
            ports: [{ id: 'p1', name: 'Port 1' }],
            pinned: name === 'cabinet',
          },
  }));
  const { next } = applyPageCode(
    project,
    project.documents[0].id,
    base,
    JSON.stringify(input),
    id,
    networkTime,
  );
  const page = networkPage(next);
  const layout = previewNetwork(next, page, { ids: [], orthogonal: true });
  expect(layout?.count).toBe(2);
  expect(layout?.after.overlaps).toBe(0);
  expect(layout?.page.nodes.slice(2)).toEqual(page.nodes.slice(2));
  expect(layout?.page.nodes.map(networkDevice)).toEqual(
    page.nodes.map(networkDevice),
  );
});

test('reduce actual campus crossings deterministically, cancel by discarding the preview, commit once and reopen', async () => {
  const p = campusNetwork(),
    base = networkPage(p),
    doc = p.documents[0].id;
  const initial = structuredClone(p);
  const command = {
    type: 'networkLayout' as const,
    base,
    ids: [],
    orthogonal: false,
  };
  const result = previewNetwork(p, base, command)!;
  expect(result.before.crossings).toBeGreaterThan(0);
  expect(result.after.crossings).toBeLessThan(result.before.crossings);
  expect(result.after.overlaps).toBe(0);
  expect(result.page).toEqual(previewNetwork(p, base, command)!.page);
  expect(p).toEqual(initial);
  const history = new StudioHistory();
  const next = history.execute(p, doc, base.id, command, networkTime);
  expect(networkPage(next)).toEqual(result.page);
  expect(history.status().undo).toBe(1);
  expect(
    networkPage(history.travel(next, doc, base.id, 'undo', networkTime)),
  ).toEqual(base);
  const reopened = await importProject(await exportProject(next));
  expect(pageCode(networkPage(reopened)).text).toBe(pageCode(result.page).text);
  expect(() => applyEdit(next, doc, base.id, command, networkTime)).toThrow();
  expect(previewNetwork(next, networkPage(next), command)?.changed).toBe(false);
});
test('leave the unselected building, pinned objects, manual bends and locked devices intact', () => {
  const p = campusNetwork(),
    base = networkPage(p);
  const [first, second, third, fourth, fifth] = base.nodes;
  first.metadata.pinned = true;
  base.connections[2].waypoints = [
    { x: 210, y: 190 },
    { x: 280, y: 210 },
  ];
  const locked = crypto.randomUUID();
  base.layers.push({ ...base.layers[0], id: locked, locked: true });
  third.layerId = locked;
  const result = previewNetwork(p, base, {
    ids: [first.id, second.id, third.id, fourth.id, fifth.id],
    orthogonal: true,
  });
  expect(result).toBeNull();
  const next = previewNetwork(p, base, { ids: [], orthogonal: true })!;
  for (const node of [first, second, third, fourth, fifth])
    expect(next.page.nodes).toContain(node);
  expect(next.page.connections[2]).toBe(base.connections[2]);
});
test('keep anchors, parallel edges, reversed links, cycles and labels on a clean home network', () => {
  const project = campusNetwork(),
    page = networkPage(project);
  page.nodes = page.nodes.slice(0, 3);
  page.nodes.forEach((n, i) => {
    n.geometry.x = i * 280;
    n.geometry.y = 0;
  });
  const [a, b, c] = page.nodes;
  page.connections.forEach((e, i) => {
    e.sourceId = i === 1 ? b.id : a.id;
    e.targetId = i === 1 ? a.id : b.id;
  });
  const before = structuredClone(page);
  const clean = previewNetwork(project, page, { ids: [], orthogonal: false })!;
  expect(clean.changed).toBe(false);
  const right = previewNetwork(project, page, { ids: [], orthogonal: true })!;
  expect(
    right.page.connections.every(
      (e) => readConnection(e).routing === 'orthogonal',
    ),
  ).toBe(true);
  expect(right.page.nodes).toEqual(before.nodes);
  expect(right.page.connections.map((e) => [e.sourceId, e.targetId])).toEqual(
    before.connections.map((e) => [e.sourceId, e.targetId]),
  );
  page.connections[1].targetId = c.id;
  page.connections[2].sourceId = c.id;
  page.connections[2].targetId = a.id;
  const cycle = previewNetwork(project, page, { ids: [], orthogonal: true })!;
  expect(cycle.after.overlaps).toBeLessThanOrEqual(cycle.before.overlaps);
  expect(cycle.page.connections.length).toBe(3);
});

test('respect unknown styles, explicit labels and the original building frames', async () => {
  const project = campusNetwork(),
    page = networkPage(project);
  const styles = [
    ['future'],
    'custom',
    { labelPosition: 'outside' },
    { labelPosition: 'above' },
  ];
  const key = 'org.koxora.element';
  styles.forEach((style, i) => {
    page.nodes[i].extensions[key] = { version: 1, style };
  });
  const command = {
    type: 'networkLayout' as const,
    base: page,
    ids: [],
    orthogonal: false,
  };
  const next = applyEdit(
    project,
    project.documents[0].id,
    page.id,
    command,
    networkTime,
  );
  const saved = networkPage(await importProject(await exportProject(next)));
  styles.forEach((style, i) =>
    expect(saved.nodes[i].extensions[key]).toEqual({ version: 1, style }),
  );
  for (const x of [-10, 450])
    page.nodes.push({
      ...page.nodes[0],
      id: crypto.randomUUID(),
      kind: 'container',
      geometry: {
        ...page.nodes[0].geometry,
        x,
        y: -20,
        width: 160,
        height: 510,
      },
    });
  expect(previewNetwork(project, page, command)).toBeNull();
});
test('allow room for cable labels when separating the buildings', () => {
  const project = campusNetwork(),
    page = networkPage(project);
  page.connections[0].extensions['org.koxora.connection'] = {
    version: 1,
    label: 'VLAN 100 · 10 Gbit/s',
  };
  const result = previewNetwork(project, page, { ids: [], orthogonal: false })!;
  expect(result.scene.connections[0].label).toContain('VLAN');
  expect(result.after.crossings).toBe(0);
  expect(result.after.overlaps).toBe(0);
  const [a, b] = [result.page.nodes[0], result.page.nodes[5]];
  expect(
    Math.abs(a.geometry.x - b.geometry.x) - a.geometry.width,
  ).toBeGreaterThan(240);
});

test('score the actual curved path and retain its control points', () => {
  const project = campusNetwork(),
    page = networkPage(project);
  const [a, obstacle, , , , b] = page.nodes;
  page.nodes = [a, b, obstacle];
  page.connections = page.connections.slice(0, 1);
  b.geometry.y = 0;
  const edge = page.connections[0];
  edge.extensions['org.koxora.connection'] = {
    version: 1,
    routing: 'curved',
    cubicControls: true,
  };
  edge.waypoints = [
    { x: 120, y: -400 },
    { x: 460, y: -400 },
  ];
  const mid = buildScene(page).connections[0].labelPoint;
  obstacle.geometry.x = mid.x - obstacle.geometry.width / 2;
  obstacle.geometry.y = mid.y - obstacle.geometry.height / 2;
  const result = previewNetwork(project, page, { ids: [], orthogonal: true })!;
  expect(result.before.obstructions).toBeGreaterThan(0);
  expect(result.page.connections[0]).toBe(edge);
});
test('retain a label position inherited from a shared style during arrangement', () => {
  const project = campusNetwork(),
    page = networkPage(project);
  const style = {
    id: crypto.randomUUID(),
    properties: { labelPosition: 'above' },
    extensions: {},
  };
  project.documents[0].styles.push(style);
  page.nodes[0].styleId = style.id;
  page.nodes[0].extensions['org.koxora.element'] = { version: 1 };
  const result = previewNetwork(project, page, { ids: [], orthogonal: false })!;
  expect(result.page.nodes[0].extensions).toEqual(page.nodes[0].extensions);
  expect(
    result.scene.nodes.find((n) => n.id === page.nodes[0].id)?.style
      .labelPosition,
  ).toBe('above');
});
