import { test, expect } from 'vitest';
import { exportProject, importProject } from '@koxora/project';
import {
  applyEdit,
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
