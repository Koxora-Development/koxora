import { expect, test } from 'vitest';
import { networkWarnings } from '@koxora/editor-core';
import {
  exportProject,
  importProject,
  NETWORK_KEY,
  networkDevice,
  validRackPosition,
} from '@koxora/project';
import { equipmentRack } from '../../../tests/fixtures/network-rack';
import { networkPage } from '../../../tests/fixtures/network';
import { change } from './network-drafts';
import { rackNames, rackPlan } from './network-rack';
import { networkTargets } from './network-targets';

test('show exact overlapping units and find a continuous gap without mutating the drawing', async () => {
  const page = networkPage(
    await importProject(await exportProject(equipmentRack())),
  );
  const before = structuredClone(page);
  const { nodes } = page;
  const server = nodes[0],
    draft = networkDevice(server)!;
  const preview = rackPlan(nodes, server.id, draft, 20);
  expect(preview).toMatchObject({
    first: 8,
    free: 9,
    conflicts: 2,
    placed: true,
    overlap: true,
    outside: false,
  });
  expect(preview.bands?.filter((b) => b.selected)).toEqual([
    { low: 6, high: 7, selected: true, count: 1, occupants: [nodes[1].id] },
    { low: 5, high: 5, selected: true, count: 0, occupants: [] },
  ]);
  expect(rackPlan(nodes, server.id, { ...draft, unit: 8 }, 20)).toMatchObject({
    free: 7,
    conflicts: 0,
    first: 8,
    placed: true,
    overlap: false,
  });
  expect(page).toEqual(before);
});

test('release only the moving device and reserve hidden and locked peers across the preview boundary', () => {
  const page = networkPage(equipmentRack()),
    nodes = page.nodes;
  const device = nodes[0];
  const draft = { rack: 'WEST', height: 3 };
  expect(rackPlan(nodes, device.id, draft, 7)).toMatchObject({
    first: undefined,
    outside: true,
    free: 2,
  });
  expect(rackPlan(nodes, device.id, { ...draft, unit: 12 }, 13)).toMatchObject({
    placed: false,
    outside: true,
    free: 5,
  });
  const reserved = { ...draft, unit: 13, height: 2 };
  expect(rackPlan(nodes, device.id, reserved, 15)).toMatchObject({
    first: 4,
    overlap: true,
    conflicts: 2,
  });
  const moving = nodes[3];
  expect(rackPlan(nodes, moving.id, { ...draft, unit: 2 }, 4)).toMatchObject({
    first: 1,
    placed: true,
    overlap: false,
  });
  networkDevice(nodes[6])!.rack = 'Restricted';
  const targets = networkTargets(page, (k) => k);
  expect(rackNames(nodes, targets.items)).toEqual(['West', 'East']);
  expect(
    rackPlan(nodes, device.id, { ...reserved, rack: 'restricted' }, 15).overlap,
  ).toBe(true);
});

test('the preview and warnings use the same case and Unicode matching without changing stored names', () => {
  const page = networkPage(equipmentRack());
  const [a, b] = page.nodes;
  networkDevice(a)!.rack = 'Étage';
  networkDevice(b)!.rack = 'E\u0301TAGE';
  expect(networkWarnings(page)).toEqual([
    { problem: 'rack', items: [a.id, b.id] },
  ]);
  expect(rackNames(page.nodes, networkTargets(page, (k) => k).items)).toEqual([
    'Étage',
    'West',
    'East',
  ]);
  expect(rackPlan(page.nodes, a.id, networkDevice(a)!, 7)).toMatchObject({
    conflicts: 2,
    first: 1,
  });
  expect(networkDevice(b)!.rack).toBe('E\u0301TAGE');
});

test('guard the archive boundary, malformed drafts and incomplete edits on another device', () => {
  const { nodes } = networkPage(equipmentRack());
  const id = nodes[0].id;
  const rack = 'West';
  expect(validRackPosition({ rack })).toBe(true);
  expect(validRackPosition({ unit: 1 })).toBe(false);
  expect(validRackPosition({ height: 1, rack })).toBe(false);
  expect(validRackPosition({ unit: 99, height: 2, rack })).toBe(true);
  expect(validRackPosition({ unit: 99, height: 3, rack })).toBe(false);
  expect(rackPlan(nodes, id, { rack, unit: 100 }, 100).placed).toBe(true);
  for (const limit of [-1, 0, 1.1, 101, Infinity, NaN]) {
    expect(rackPlan(nodes, id, { rack }, limit).error).toBe(
      'network.rackSizeHelp',
    );
  }
  expect(rackPlan(nodes, id, { rack: ' West' }, 100).error).toBe(
    'network.rackNameHelp',
  );
  const draft = networkDevice(nodes[1])!;
  for (const raw of ['-2', '0', '1e', '10.5', '00000000009', '123456789']) {
    const bad = change(draft, 'height', raw, true);
    expect(rackPlan(nodes, id, bad, 100).error).toBe('network.rackSizeHelp');
    nodes[1].extensions[NETWORK_KEY] = bad;
    expect(rackPlan(nodes, id, { rack }, 100).error).toBe(
      'network.rackPeerInvalid',
    );
    expect(rackPlan(nodes, id, { rack: 'East' }, 100).first).toBe(3);
  }
});

test('bound crowded rows and group by identity even when adjacent ranges have equal counts', () => {
  const { nodes } = networkPage(equipmentRack());
  const all = nodes.map((node, i) => ({
    ...node,
    extensions: {
      [NETWORK_KEY]: {
        version: 1,
        ports: [],
        rack: 'A',
        unit: i === 1 ? 2 : 1,
        height: i <= 1 ? 1 : 2,
      },
    },
  }));
  const result = rackPlan(all, 'another', { rack: 'A', unit: 1 }, 2);
  expect(result).toMatchObject({
    first: undefined,
    free: 0,
    conflicts: 2,
    overlap: true,
  });
  expect(result.bands?.map((b) => [b.count, b.occupants])).toEqual([
    [6, [nodes[1].id, nodes[2].id]],
    [6, [nodes[0].id, nodes[2].id]],
  ]);
});
