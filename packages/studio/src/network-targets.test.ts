import { expect, test } from 'vitest';
import { NETWORK_KEY, networkDevice } from '@koxora/project';
import { campusNetwork, networkPage } from '../../../tests/fixtures/network';
import { CONNECTION_KEY } from '@koxora/editor-core';
import {
  deviceWiring,
  networkTargets,
  shortCableName,
} from './network-targets';

const page = () => networkPage(campusNetwork());

test('socket search keeps the full editable label and excludes protected text', () => {
  const base = page();
  const edge = base.connections[0];
  const label = 'a'.repeat(124) + 'Fiber';
  edge.extensions[CONNECTION_KEY] = { version: 1, label };
  edge.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p1' };
  const used = () =>
    deviceWiring(
      edge.sourceId!,
      base.connections,
      networkTargets(base, (key) => key),
    ).used.get('p1')![0];
  expect(used()).toBe('#1 · ' + label);
  expect(shortCableName(used())).toHaveLength(110);
  base.layers[0].locked = true;
  expect(used()).toBe('#1');
});

test('ordinary equipment and attached cables are offered without creating profiles or reordering the menu', () => {
  const base = page();
  const [west, other, , , , east] = base.nodes;
  const [wire, existing, mixed] = base.connections;
  west.kind = 'rectangle';
  east.kind = 'ellipse';
  other.kind = 'hexagon';
  const snapshot = structuredClone(base);
  const targets = networkTargets(base, (key) => key);
  expect(targets.groups.map((group) => group.label)).toEqual([
    'palette.category.devices',
    'network.cables',
    'network.otherShapes',
    'network.otherConnections',
  ]);
  expect(targets.groups[1].items).toEqual([existing, mixed]);
  expect(targets.groups[2].items).toEqual([west, other, east]);
  expect(targets.groups[3].items).toEqual([wire]);
  expect(targets.names.get(wire.id)).toMatch(/^#1 .*West .* → .*East /);
  expect(networkDevice(west)).toBeUndefined();
  expect(base).toEqual(snapshot);
});

test('existing profiles take priority and labels, containers and unknown elements stay out of device choices', () => {
  const base = page();
  const [custom, label, container, line, unknown, junction] = base.nodes;
  custom.kind = 'rectangle';
  custom.extensions[NETWORK_KEY] = { version: 1, ports: [] };
  label.kind = 'text';
  container.kind = 'container';
  line.kind = 'line';
  unknown.kind = 'unknown-device';
  junction.kind = 'junction';
  const targets = networkTargets(base, (key) => key);
  expect(targets.groups[0].items).toEqual([custom]);
  expect(targets.shapes.size).toBe(0);
  for (const n of [label, container, line, unknown, junction])
    expect(targets.items.has(n.id)).toBe(false);
  expect(targets.items.has(base.connections[1].id)).toBe(false);
  expect(targets.items.has(base.connections[2].id)).toBe(false);
});

test('wiring keeps parallel cables and both sides of a loop distinct by endpoint and ID', () => {
  const base = page();
  const [device, peer] = base.nodes;
  const [a, b, loop] = base.connections;
  for (const edge of [a, b, loop]) {
    edge.sourceId = device.id;
    edge.targetId = edge === loop ? device.id : peer.id;
  }
  device.extensions[NETWORK_KEY] = {
    version: 1,
    ports: [
      { id: 'p1', name: 'LAN 1' },
      { id: 'p2', name: 'LAN 2' },
    ],
  };
  peer.extensions[NETWORK_KEY] = structuredClone(
    device.extensions[NETWORK_KEY],
  );
  a.extensions[NETWORK_KEY] = { version: 1, targetPort: 'p1' };
  b.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p1' };
  loop.extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: 'p1',
    targetPort: 'p2',
  };
  const targets = networkTargets(base, (key) => key);
  const { used, rows } = deviceWiring(device.id, base.connections, targets);
  expect(rows.map(({ edge, socket }) => [edge.id, socket])).toEqual([
    [a.id, 'sourcePort'],
    [b.id, 'sourcePort'],
    [loop.id, 'sourcePort'],
    [loop.id, 'targetPort'],
  ]);
  expect(used.get('p1')).toEqual(['#2', '#3']);
  expect(used.get('p2')).toEqual(['#3']);
  expect(
    deviceWiring(peer.id, base.connections, targets).used.get('p1'),
  ).toEqual(['#1']);
});

test.each(['locked', 'hidden', 'locked peer', 'unknown peer'])(
  '%s cables reserve their port but cannot be edited from a device',
  (mode) => {
    const base = page();
    const device = base.nodes[0],
      peer = base.nodes[5],
      edge = base.connections[0];
    device.extensions[NETWORK_KEY] = {
      version: 1,
      ports: [{ id: 'p1', name: 'WAN' }],
    };
    edge.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p1' };
    const layer = {
      ...base.layers[0],
      id: crypto.randomUUID(),
      visible: mode !== 'hidden',
      locked: mode !== 'hidden',
    };
    base.layers.push(layer);
    if (mode === 'locked peer') peer.layerId = layer.id;
    else if (mode === 'unknown peer') peer.kind = 'future-device';
    else edge.layerId = layer.id;
    const targets = networkTargets(base, (key) => key);
    expect(targets.items.has(device.id)).toBe(true);
    expect(targets.items.has(edge.id)).toBe(false);
    const wiring = deviceWiring(device.id, base.connections, targets);
    expect(wiring.rows).toHaveLength(0);
    expect(wiring.used.get('p1')).toEqual(['#1']);
  },
);
