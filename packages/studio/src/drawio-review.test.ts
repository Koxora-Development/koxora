import { expect, test } from 'vitest';
import { buildScene } from '@koxora/editor-core';
import { campusNetwork, networkPage } from '../../../tests/fixtures/network';
import { filterReviewRows, reviewRows } from './drawio-review';

test('only visible devices contribute their translated replacement names to search', () => {
  const scene = buildScene(networkPage(campusNetwork()));
  const rows = reviewRows(
    [
      {
        id: 'a',
        elementId: scene.nodes[0].id,
        properties: ['shape'],
        device: 'isometric-switch',
      },
      {
        id: 'b',
        elementId: 'absent',
        properties: ['shape'],
        device: 'isometric-switch',
      },
    ],
    scene,
    'de',
  );
  expect(rows[0].symbol).toBe('Isometrischer Netzwerk-Switch');
  expect(rows[1].symbol).toBe('');
  expect(filterReviewRows(rows, 'netzwerk-switch')).toEqual([rows[0]]);
});

test('review locations use visible geometry, external labels and the converted path', () => {
  const scene = buildScene(networkPage(campusNetwork()));
  const node = scene.nodes[0];
  const edge = scene.connections[0];
  const original = structuredClone(scene);
  const [shape, caption] = reviewRows(
    [
      { id: 'device', elementId: node.id, properties: ['fontFamily'] },
      { id: 'speed', elementId: edge.id, properties: ['edgeLabel'] },
    ],
    scene,
  );
  expect(shape.location).toEqual({ id: 'device', bounds: node.visualBounds });
  expect(shape.location!.bounds.height).toBeGreaterThan(node.bounds.height);
  expect(caption.location).toEqual({
    id: 'speed',
    bounds: edge.bounds,
    path: edge.path,
    strokeWidth: edge.style.strokeWidth,
    labelPoint: edge.labelPoint,
  });
  expect(scene).toEqual(original);
});

test('source IDs cannot match hidden, missing or unrelated objects by coincidence', () => {
  const page = networkPage(campusNetwork());
  const hidden = page.nodes[0];
  const layer = { ...page.layers[0], id: crypto.randomUUID(), visible: false };
  hidden.layerId = layer.id;
  page.layers.push(layer);
  const scene = buildScene(page);
  const rows = reviewRows(
    [
      { id: scene.nodes[0].id, properties: ['background'] },
      { id: 'hidden', elementId: hidden.id, properties: ['layer'] },
      { id: 'absent', elementId: 'missing', properties: ['shape'] },
    ],
    scene,
  );
  for (const row of rows) {
    expect(row.location).toBeUndefined();
    expect(row.label).toBe('');
  }
  expect(filterReviewRows(rows, 'West')).toHaveLength(0);
});

test('transparent shapes and cables cannot be located or searched through their captions', () => {
  const scene = buildScene(networkPage(campusNetwork()));
  const objects = [scene.nodes[0], scene.connections[0]];
  const changes = objects.map((item, index) => {
    item.style = { ...item.style, opacity: 0 };
    item.label = 'Private room';
    return {
      id: String(index),
      elementId: item.id,
      properties: ['fontFamily'],
    };
  });
  const rows = reviewRows(changes, scene);
  expect(rows.every((row) => !row.location && !row.label)).toBe(true);
  expect(filterReviewRows(rows, 'Private')).toHaveLength(0);
});

test('match literal cell IDs, Unicode labels and property names without changing source order', () => {
  const scene = buildScene(networkPage(campusNetwork()));
  const node = scene.nodes[0];
  node.label = 'Köln\n  Nord';
  const rows = reviewRows(
    [
      { id: 'office[a]', elementId: node.id, properties: ['fontFamily'] },
      { id: 'office[b]', properties: ['shape'] },
    ],
    scene,
  );
  for (const query of ['  KO\u0308LN NORD ', '[a]', 'fontfamily'])
    expect(filterReviewRows(rows, query)).toEqual([rows[0]]);
  expect(filterReviewRows(rows, 'OFFICE')).toEqual(rows);
  expect(filterReviewRows(rows, '  ')).toEqual(rows);
  expect(filterReviewRows(rows, '[ab]')).toEqual([]);
});
