import { test, expect } from 'vitest';
import {
  networkCable,
  exportProject,
  importProject,
  type Page,
} from '@koxora/project';
import {
  applyEdit,
  buildScene,
  canBendConnection,
  CONNECTION_KEY,
  ELEMENT_KEY,
  exportPageCode,
  pageCode,
  previewNetwork,
  readConnection,
  StudioHistory,
} from './index';
import {
  campusNetwork,
  networkPage,
  networkTime as now,
} from '../../../tests/fixtures/network';

const id = () => crypto.randomUUID();
const route = (base: Page, ids: string[] = []) => ({
  type: 'networkLayout' as const,
  base,
  ids,
  orthogonal: false,
  routeOnly: true,
});

function obstructed() {
  const project = campusNetwork();
  const base = networkPage(project);
  const [a, obstacle, , , , b] = base.nodes;
  base.nodes = [a, obstacle, b];
  base.nodes.forEach((n, i) => {
    n.geometry.x = 320 * i;
    n.geometry.y = 160;
  });
  base.connections.length = 1;
  const edge = base.connections[0];
  edge.extensions[CONNECTION_KEY] = {
    version: 1,
    sourceAnchor: 'east',
    targetAnchor: 'west',
    label: '10 Gbit/s',
    routing: 'straight',
    arrow: true,
  };
  return { project, base, a, b, edge, obstacle };
}

test('route around a server without moving pinned hardware or reassigning sockets, undo once and reopen', async () => {
  const { project, base, a, b, edge } = obstructed();
  const doc = project.documents[0].id;
  const configured = applyEdit(
    project,
    doc,
    base.id,
    {
      type: 'network',
      base,
      entries: [
        {
          id: a.id,
          value: {
            version: 1,
            pinned: true,
            ports: [{ id: 'p1', name: 'WAN', patch: 'PP/8' }],
          },
        },
        {
          id: b.id,
          value: {
            version: 1,
            pinned: true,
            ports: [{ id: 'p2', name: 'LAN 02' }],
          },
        },
        {
          id: edge.id,
          value: {
            version: 1,
            sourcePort: 'p1',
            targetPort: 'p2',
            medium: 'fiber',
          },
        },
      ],
    },
    now,
  );
  const page = networkPage(configured),
    saved = structuredClone(page),
    command = route(page);
  const result = previewNetwork(configured, page, command)!;
  expect(result.summary).toEqual({ rerouted: 1, fixed: 0, unresolved: 0 });
  expect(result.before.obstructions).toBe(1);
  expect(result.after).toMatchObject({
    obstructions: 0,
    crossings: 0,
    overlaps: 0,
  });
  expect(result.page.nodes).toBe(page.nodes);
  expect(result.page).toEqual(previewNetwork(configured, page, command)!.page);
  expect(page).toEqual(saved);
  const path = result.scene.connections[0];
  const old = buildScene(page).connections[0].points;
  expect([path.points[0], path.points.at(-1)]).toEqual(old);
  expect(path.grips).toHaveLength(4);
  expect(path.grips).toEqual(result.page.connections[0].waypoints);
  for (const [i, p] of path.points.slice(1).entries())
    expect(
      Math.min(
        Math.abs(p.x - path.points[i].x),
        Math.abs(p.y - path.points[i].y),
      ),
    ).toBeLessThan(1e-6);
  expect(readConnection(result.page.connections[0])).toEqual({
    ...readConnection(edge),
    routing: 'orthogonal',
  });
  expect(networkCable(result.page.connections[0])).toEqual(
    networkCable(page.connections[0]),
  );
  const history = new StudioHistory();
  const next = history.execute(configured, doc, page.id, command, now);
  const reopened = networkPage(await importProject(await exportProject(next)));
  expect(JSON.parse(pageCode(reopened).text)).toEqual(
    JSON.parse(pageCode(result.page).text),
  );
  expect(() => exportPageCode(pageCode(reopened), id, now)).not.toThrow();
  expect(previewNetwork(next, networkPage(next), command)?.summary).toEqual({
    rerouted: 0,
    fixed: 1,
    unresolved: 0,
  });
  expect(() => applyEdit(next, doc, page.id, command, now)).toThrow();
  expect(networkPage(history.travel(next, doc, page.id, 'undo', now))).toEqual(
    saved,
  );
  const change = {
    type: 'bends' as const,
    id: edge.id,
    points: path.grips!.map((p, i) => (i === 3 ? { x: p.x + 8, y: p.y } : p)),
  };
  const edited = applyEdit(next, doc, page.id, change, now);
  expect(networkPage(edited).connections[0].waypoints).toEqual(change.points);
  const reset = applyEdit(edited, doc, page.id, { ...change, points: [] }, now);
  expect(networkPage(reset).connections[0].waypoints).toEqual([]);
});

test('only reroute selected cables or pairs of devices, including a caption below an unrelated device', () => {
  const { project, base, a, b, edge, obstacle } = obstructed();
  obstacle.geometry.y = 95;
  edge.extensions[CONNECTION_KEY] = { version: 1 };
  const selection = (ids: string[]) =>
    previewNetwork(project, base, route(base, ids))!;
  expect(selection([a.id]).changed).toBe(false);
  expect(selection([obstacle.id]).changed).toBe(false);
  const preview = selection([a.id, b.id]);
  expect(preview.before.obstructions).toBe(1);
  expect(preview.after.obstructions).toBe(0);
  expect(preview.after.overlaps).toBe(0);
  expect(preview.scene.connections[0].points.some((p) => p.y > 215)).toBe(true);
  expect(selection([edge.id]).page).toEqual(preview.page);
  obstacle.geometry.y = -180;
  expect(selection([]).page).toBe(base);
});

test('skip existing bends, locked devices, curves, free ends, loops and non-network content', () => {
  const { project, base, edge, a, b } = obstructed();
  const preview = () => previewNetwork(project, base, route(base))!;
  const locked = id();
  base.layers.push({ ...base.layers[0], id: locked, locked: true });
  b.layerId = locked;
  expect(preview().summary?.fixed).toBe(1);
  b.layerId = a.layerId;
  base.connections = [
    {
      ...edge,
      waypoints: [
        { x: 10, y: 15 },
        { x: 30, y: 0 },
      ],
    },
    { ...edge, id: id(), layerId: locked },
    {
      ...edge,
      id: id(),
      extensions: { [CONNECTION_KEY]: { version: 1, routing: 'curved' } },
    },
    { ...edge, id: id(), targetId: undefined, targetPoint: { x: 690, y: 205 } },
    { ...edge, id: id(), targetId: a.id },
  ];
  expect(preview().summary).toEqual({ rerouted: 0, fixed: 5, unresolved: 0 });
  expect(preview().page).toBe(base);
  base.connections = [edge];
  a.kind = b.kind = 'rectangle';
  expect(preview().page).toBe(base);
});

test('keep an unroutable explicit endpoint intact, with an explanation and no empty history step', () => {
  const { project, base, obstacle, edge } = obstructed();
  Object.assign(obstacle.geometry, { x: 40, y: 120, width: 360, height: 210 });
  const result = previewNetwork(project, base, route(base))!;
  expect(result.summary).toEqual({ rerouted: 0, fixed: 0, unresolved: 1 });
  expect(result.page.connections[0]).toBe(edge);
  expect(() =>
    applyEdit(project, project.documents[0].id, base.id, route(base), now),
  ).toThrow();
});

test('preserve opaque four-point data and only enable editable handles on orthogonal paths', () => {
  const { project, base, edge } = obstructed();
  const points = [
    { x: 1, y: 2 },
    { x: 2, y: 7 },
    { x: 3, y: 7 },
    { x: 5, y: 1 },
  ];
  const edit = () =>
    applyEdit(
      project,
      project.documents[0].id,
      base.id,
      { type: 'bends', id: edge.id, points },
      now,
    );
  expect(edit).toThrow();
  edge.extensions[CONNECTION_KEY] = { version: 1, routing: 'orthogonal' };
  edge.waypoints = points.map((p) => ({ ...p, imported: true }));
  expect(canBendConnection(edge)).toBe(false);
  expect(edit).toThrow();
});

test('use two bends between upward ports and keep a reversed cable on a distinct track', () => {
  const { project, base, a, b, edge, obstacle } = obstructed();
  obstacle.geometry.y = 140;
  edge.extensions[CONNECTION_KEY] = {
    version: 1,
    sourceAnchor: 'north',
    targetAnchor: 'north',
    label: 'LAN',
  };
  base.connections.push({
    ...edge,
    id: id(),
    sourceId: b.id,
    targetId: a.id,
    extensions: {
      [CONNECTION_KEY]: {
        version: 1,
        sourceAnchor: 'north',
        targetAnchor: 'north',
        label: 'WAN',
      },
    },
  });
  const result = previewNetwork(project, base, route(base))!;
  expect(result.page.connections[0].waypoints).toHaveLength(2);
  expect(result.summary?.rerouted).toBe(2);
  expect(result.after).toMatchObject({
    obstructions: 0,
    crossings: 0,
    overlaps: 0,
  });
  expect(result.page.connections[0].waypoints[0].y).not.toBe(
    result.page.connections[1].waypoints[0].y,
  );
  expect(result.page.connections[1].sourceId).toBe(b.id);
});

test('work around the label of an unselected cable while keeping its path', () => {
  const { project, base, edge } = obstructed();
  base.nodes.splice(1, 1);
  edge.extensions[CONNECTION_KEY] = {
    version: 1,
    sourceAnchor: 'east',
    targetAnchor: 'west',
  };
  const other = {
    id: id(),
    layerId: edge.layerId,
    relationType: edge.relationType,
    sourcePoint: { x: 310, y: 222 },
    targetPoint: { x: 470, y: 222 },
    waypoints: [],
    extensions: { [CONNECTION_KEY]: { version: 1, label: 'Patch 09' } },
  };
  base.connections.push(other);
  const result = previewNetwork(project, base, route(base, [edge.id]))!;
  expect(result.before.obstructions).toBe(1);
  expect(result.after.obstructions).toBe(0);
  expect(result.page.connections[1]).toBe(other);
});

test('lower the crossing count on a campus without moving a device or introducing obstructions', () => {
  const project = campusNetwork(),
    base = networkPage(project);
  const result = previewNetwork(project, base, route(base))!;
  expect(result.before.crossings).toBe(3);
  expect(result.after.crossings).toBeLessThan(3);
  expect(result.after.overlaps).toBe(0);
  expect(result.after.obstructions).toBe(0);
  expect(result.page.nodes).toBe(base.nodes);
});

test('unlabelled parallel cables on the same pair of anchors do not hide one another', () => {
  const { project, base, edge } = obstructed();
  edge.extensions[CONNECTION_KEY] = {
    version: 1,
    sourceAnchor: 'east',
    targetAnchor: 'west',
  };
  base.connections.push({
    ...edge,
    id: id(),
    extensions: {
      [CONNECTION_KEY]: {
        version: 1,
        sourceAnchor: 'east',
        targetAnchor: 'west',
        arrow: true,
      },
    },
  });
  const result = previewNetwork(project, base, route(base))!;
  expect(result.summary?.rerouted).toBe(2);
  const [first, second] = result.page.connections;
  expect(first.waypoints[1].y).not.toBe(second.waypoints[1].y);
  expect(result.after).toMatchObject({ obstructions: 0, crossings: 0 });
});

test('ignore transparent objects and keep a visible lead to an invisible device fixed', () => {
  const { project, base, edge, a, obstacle } = obstructed();
  const preview = () => previewNetwork(project, base, route(base))!;
  const hidden = { version: 1, style: { opacity: 0 } };
  const original = edge.extensions[CONNECTION_KEY];
  edge.extensions[CONNECTION_KEY] = hidden;
  expect(preview().page).toBe(base);
  edge.extensions[CONNECTION_KEY] = original;
  const originalNode = obstacle.extensions[ELEMENT_KEY];
  obstacle.extensions[ELEMENT_KEY] = hidden;
  expect(preview().before.obstructions).toBe(0);
  expect(preview().page).toBe(base);
  obstacle.extensions[ELEMENT_KEY] = originalNode;
  a.extensions[ELEMENT_KEY] = hidden;
  expect(preview().summary?.fixed).toBe(1);
  expect(preview().page).toBe(base);
});

test('preserve imported isometric directions during JSON reconstruction without accepting malformed anchors', () => {
  const { project, base, edge } = obstructed();
  edge.extensions[CONNECTION_KEY] = {
    version: 1,
    sourceAnchor: { x: 1, y: 0.5 },
    targetAnchor: { x: 0, y: 0.5 },
  };
  const result = previewNetwork(project, base, route(base))!;
  const code = pageCode(result.page);
  const json = JSON.parse(code.text);
  expect(result.summary?.rerouted).toBe(1);
  expect(json.connections[0].from.anchor).toEqual({ x: 1, y: 0.5 });
  expect(() => exportPageCode(code, id, now)).not.toThrow();
  for (const anchor of [
    { x: 2, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 1, y: 0.5, extra: 1 },
    'side',
  ]) {
    json.connections[0].from.anchor = anchor;
    expect(() =>
      exportPageCode({ ...code, text: JSON.stringify(json) }, id, now),
    ).toThrow('connections[0].from.anchor');
  }
});
