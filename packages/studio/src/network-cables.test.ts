import { expect, test } from 'vitest';
import { CONNECTION_KEY, networkWarnings } from '@koxora/editor-core';
import { NETWORK_KEY, networkDevice } from '@koxora/project';
import { networkPage } from '../../../tests/fixtures/network';
import { equipmentRack } from '../../../tests/fixtures/network-rack';
import { networkTargets } from './network-targets';
import { cableRows, filterCables } from './network-cables';

const page = () => networkPage(equipmentRack());
function rows(base: ReturnType<typeof page>) {
  return cableRows(
    base,
    networkTargets(base, (key) => key),
    networkWarnings(base),
  );
}

test('match full device and cable captions, composed patch references and exact cable numbers', () => {
  const base = page();
  const first = base.connections[0];
  const prefix = 'x'.repeat(140);
  first.extensions[CONNECTION_KEY] = { version: 1, label: prefix + 'Uplink' };
  base.nodes[0].content.text = prefix + 'Zürich';
  networkDevice(base.nodes[1])!.ports[0].patch = 'Panneau e\u0301tage';
  for (let i = 5; i <= 10; i++)
    base.connections.push({
      ...structuredClone(base.connections[1]),
      id: crypto.randomUUID(),
    });
  const snapshot = structuredClone(base);
  const all = rows(base);
  expect(all).toHaveLength(10);
  for (const q of [' #1 ', ' uplink ', 'Zu\u0308rich', 'ÉTAGE', 'sfp+ 1']) {
    expect(filterCables(all, q, 'allCables')).toEqual([all[0]]);
    expect(filterCables(all, q, 'missingPorts')).toHaveLength(0);
  }
  expect(filterCables(all, '#10', 'missingPorts')).toEqual([all[9]]);
  expect(filterCables(all, '', 'cableWarnings')).toEqual([]);
  expect(base).toEqual(snapshot);
});

test('trace loops and different devices with equal socket IDs against the current draft', () => {
  const base = page();
  const targets = networkTargets(base, (key) => key);
  const draft = structuredClone(base);
  const [server, core] = draft.nodes;
  const [first, loop] = draft.connections;
  const from = networkDevice(server)!.ports[0];
  const to = networkDevice(core)!.ports[0];
  to.id = from.id;
  to.name = 'Edited';
  first.extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: from.id,
    targetPort: to.id,
  };
  loop.targetId = loop.sourceId;
  loop.extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: to.id,
    targetPort: to.id,
  };
  const all = cableRows(draft, targets, networkWarnings(draft));
  expect(all[0].source?.port).toBe(from);
  expect(all[0].target?.port).toBe(to);
  expect(all[1].source?.port).toBe(to);
  expect(all[1].target?.port).toBe(to);
  expect(all[1].problems).toEqual(['socket']);
  expect(filterCables(all, 'edited', 'cableWarnings')).toEqual(all.slice(0, 2));
});

test('include ordinary and floating connections while protecting reserved ports and cable text', () => {
  const base = page();
  const [first, hidden, ordinary, free] = base.connections;
  for (const node of base.nodes.slice(4, 6)) {
    node.kind = 'rectangle';
    delete node.extensions[NETWORK_KEY];
  }
  hidden.layerId = base.layers[1].id;
  hidden.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p2' };
  hidden.extensions[CONNECTION_KEY] = { version: 1, label: 'Secret' };
  delete ordinary.targetId;
  ordinary.targetPoint = { x: 810, y: 10 };
  const all = rows(base);
  expect(all.map((row) => row.id)).toEqual([first.id, ordinary.id, free.id]);
  expect(all[1].target).toBeUndefined();
  expect(all[2].name).toBe('#4');
  expect(filterCables(all, 'secret', 'allCables')).toHaveLength(0);
  expect(filterCables(all, '', 'missingPorts')).toEqual(all.slice(1));
  expect(filterCables(all, '', 'cableWarnings')).toEqual([all[0]]);
});
