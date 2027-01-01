import { expect, test } from 'vitest';
import { CONNECTION_KEY } from '@koxora/editor-core';
import {
  MAX_NETWORK_PORTS,
  NETWORK_KEY,
  networkCable,
  networkDevice,
  type Page,
} from '@koxora/project';
import { networkPage } from '../../../tests/fixtures/network';
import { equipmentRack } from '../../../tests/fixtures/network-rack';
import { networkTargets } from './network-targets';
import { filterPorts, portRows } from './network-port-overview';

const targets = (page: Page) => networkTargets(page, (key) => key);

test('stage a reassignment between device-local ports without changing the saved page', () => {
  const base = networkPage(equipmentRack());
  const menu = targets(base);
  const snapshot = structuredClone(base);
  const draft = structuredClone(base);
  const [server, core] = draft.nodes;
  const ports = networkDevice(core)!.ports;
  ports.push({ id: 'p1', name: 'New uplink', medium: 'fiber' });
  networkCable(draft.connections[0])!.targetPort = 'p1';

  const rows = portRows(draft, menu);
  expect(rows.map((r) => [r.deviceId, r.port.id, r.ends])).toEqual([
    [server.id, 'p1', 1],
    [core.id, 'p2', 0],
    [core.id, 'p1', 1],
  ]);
  expect(filterPorts(rows, '', 'freePorts', 'allMedia')).toEqual([rows[1]]);
  expect(filterPorts(rows, 'uplink', 'occupiedPorts', 'fiber')).toEqual([
    rows[2],
  ]);
  expect(filterPorts(rows, 'uplink', 'freePorts', 'fiber')).toEqual([]);
  expect(portRows(base, menu).map((r) => r.ends)).toEqual([1, 1]);
  expect(base).toEqual(snapshot);
});

test('count both ends of a loop but offer the cable once', () => {
  const page = networkPage(equipmentRack());
  const [wire, loop] = page.connections;
  delete networkCable(wire)!.targetPort;
  loop.targetId = loop.sourceId;
  loop.extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: 'p2',
    targetPort: 'p2',
  };
  const rows = portRows(page, targets(page));
  expect(rows[1]).toMatchObject({
    ends: 2,
    reserved: false,
    cables: [{ id: loop.id, name: '#2' }],
  });
  expect(filterPorts(rows, '', 'sharedPorts', 'allMedia')).toEqual([rows[1]]);
  expect(filterPorts(rows, '', 'occupiedPorts', 'allMedia')).toEqual(rows);
});

test.each(['locked cable', 'hidden cable', 'locked peer', 'hidden peer'])(
  'reserve a port for a %s without exposing the protected connection',
  (mode) => {
    const page = networkPage(equipmentRack());
    const [visible, protectedCable] = page.connections;
    const peer = page.nodes[2];
    const layer = page.layers[1];
    layer.visible = mode.startsWith('locked');
    layer.locked = layer.visible;
    if (mode.endsWith('peer')) peer.layerId = layer.id;
    else protectedCable.layerId = layer.id;
    networkDevice(page.nodes[6])!.ports.push({
      id: 'p1',
      name: 'Private port',
    });
    protectedCable.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'p2' };
    protectedCable.extensions[CONNECTION_KEY] = { version: 1, label: 'Secret' };

    const menu = targets(page);
    const rows = portRows(page, menu);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      ends: 2,
      reserved: true,
      cables: [{ id: visible.id, name: '#1' }],
    });
    expect(filterPorts(rows, '', 'sharedPorts', 'allMedia')).toEqual([rows[1]]);
    for (const q of ['secret', '#2', 'private'])
      expect(filterPorts(rows, q, 'allPorts', 'allMedia')).toEqual([]);

    delete networkCable(visible)!.targetPort;
    const remaining = portRows(page, menu);
    expect(remaining[1]).toMatchObject({ ends: 1, reserved: true, cables: [] });
    expect(filterPorts(remaining, '', 'freePorts', 'allMedia')).toEqual([]);
  },
);

test('search every socket, full labels and exact cable numbers with combined filters', () => {
  const page = networkPage(equipmentRack());
  const core = page.nodes[1];
  const prefix = 'x'.repeat(140);
  core.content.text = prefix + 'Zürich';
  const ports = networkDevice(core)!.ports;
  for (let i = 2; i <= MAX_NETWORK_PORTS; i++)
    ports.push({ id: 'lan' + i, name: 'LAN ' + i, medium: 'copper' });
  const last = ports.at(-1)!;
  last.patch = 'Panneau e\u0301tage';
  const second = page.connections[1];
  while (page.connections.length < 20)
    page.connections.push({
      ...structuredClone(second),
      id: crypto.randomUUID(),
    });
  second.extensions[NETWORK_KEY] = { version: 1, sourcePort: 'lan2' };
  const cable = page.connections[19];
  cable.extensions[NETWORK_KEY] = {
    version: 1,
    sourcePort: last.id,
    medium: 'fiber',
  };
  cable.extensions[CONNECTION_KEY] = { version: 1, label: prefix + 'North' };

  const rows = portRows(page, targets(page));
  expect(rows).toHaveLength(MAX_NETWORK_PORTS + 1);
  expect(
    filterPorts(rows, ' Zu\u0308rich ', 'freePorts', 'copper'),
  ).toHaveLength(MAX_NETWORK_PORTS - 3);
  expect(filterPorts(rows, ' #2 ', 'occupiedPorts', 'allMedia')).toEqual([
    rows[2],
  ]);
  for (const q of ['#20', ' north ', 'ÉTAGE', last.name])
    expect(filterPorts(rows, q, 'occupiedPorts', 'copper')).toEqual([
      rows.at(-1),
    ]);
  expect(filterPorts(rows, '#20', 'allPorts', 'fiber')).toEqual([]);
});
