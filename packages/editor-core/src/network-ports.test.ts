import { expect, test } from 'vitest';
import {
  networkDevice,
  networkCable,
  NETWORK_FEATURE,
  NETWORK_KEY,
  validNetworkPage,
  validateProject,
  exportProject,
  importProject,
  type NetworkEntry,
  type DeviceNetwork,
  type Project,
} from '@koxora/project';
import {
  campusNetwork,
  networkPage,
  networkTime as now,
} from '../../../tests/fixtures/network';
import {
  applyEdit,
  applyPageCode,
  exportPageCode,
  pageCode,
  readConnection,
  resolveAppearance,
  StudioHistory,
  networkWarnings,
  previewNetwork,
} from './index';

const id = () => crypto.randomUUID();
function edit(p: Project, entries: NetworkEntry[]) {
  const base = networkPage(p);
  return applyEdit(
    p,
    p.documents[0].id,
    base.id,
    { type: 'network', entries, base },
    now,
  );
}
function wired() {
  const p = campusNetwork(),
    base = networkPage(p);
  const a = base.nodes[0],
    b = base.nodes[5],
    cable = base.connections[0];
  const ports: DeviceNetwork['ports'] = [
    {
      id: 'p1',
      name: 'WAN',
      medium: 'copper',
      speed: 1000,
      patch: 'Panel 2 / B',
    },
    { id: 'p2', name: 'LAN 1' },
  ];
  return edit(p, [
    {
      id: a.id,
      value: {
        version: 1,
        ports,
        ip: '192.0.2.1/24',
        vlan: 20,
        mac: '00:11:22:33:44:55',
        rack: 'East',
        unit: 5,
        height: 2,
        pinned: true,
      },
    },
    { id: b.id, value: { version: 1, ports, ip: '2001:db8::2/64', vlan: 20 } },
    {
      id: cable.id,
      value: {
        version: 1,
        sourcePort: 'p1',
        targetPort: 'p1',
        speed: 1000,
        medium: 'copper',
      },
    },
  ]);
}
test('port names survive native JSON, alias remapping, archives, undo and redo', async () => {
  const p = wired(),
    page = networkPage(p),
    doc = p.documents[0].id;
  expect(networkWarnings(page)).toEqual([]);
  expect(p.manifest.requiredFeatures).toContain(NETWORK_FEATURE);
  expect(
    previewNetwork(p, page, { ids: [], orthogonal: true })!.page.nodes[0],
  ).toBe(page.nodes[0]);
  const base = pageCode(page),
    data = JSON.parse(base.text);
  data.shapes[0].network.ports[0].name = 'Uplink';
  const next = applyPageCode(p, doc, base, JSON.stringify(data), id, now).next;
  const stored = await importProject(await exportProject(next));
  const result = networkPage(stored);
  expect(networkDevice(result.nodes[0])?.ports[0].name).toBe('Uplink');
  expect(networkCable(result.connections[0])?.sourcePort).toBe('p1');
  expect(() => exportPageCode(pageCode(result), id, now)).not.toThrow();
  expect(result.layers).toEqual(page.layers);
  expect(result.nodes[3]).toEqual(page.nodes[3]);
  const legacy = campusNetwork(),
    history = new StudioHistory(),
    original = networkPage(legacy);
  const device = original.nodes[0],
    value = networkDevice(page.nodes[0])!;
  const changed = history.execute(
    legacy,
    legacy.documents[0].id,
    original.id,
    { type: 'network', base: original, entries: [{ id: device.id, value }] },
    now,
  );
  const undo = history.travel(
    changed,
    legacy.documents[0].id,
    original.id,
    'undo',
    now,
  );
  expect(networkPage(undo)).toEqual(original);
  expect(undo.manifest.requiredFeatures).toEqual(
    legacy.manifest.requiredFeatures,
  );
  expect(
    networkPage(
      history.travel(undo, legacy.documents[0].id, original.id, 'redo', now),
    ),
  ).toEqual(networkPage(changed));
});
test('copy and delete keep references scoped to the copied pair and never rebind occupied ports', () => {
  const p = wired(),
    page = networkPage(p),
    doc = p.documents[0].id;
  const a = page.nodes[0],
    b = page.nodes[5],
    link = page.connections[0];
  const ids = [a.id, b.id, link.id],
    idMap = Object.fromEntries(ids.map((i) => [i, id()]));
  const copy = applyEdit(
    p,
    doc,
    page.id,
    { type: 'duplicate', ids, idMap, offset: { x: 40, y: 50 } },
    now,
  );
  const cable = networkPage(copy).connections.at(-1)!;
  expect(cable.sourceId).toBe(idMap[a.id]);
  expect(networkCable(cable)).toEqual(networkCable(link));
  expect(
    networkWarnings(networkPage(copy)).some((w) => w.problem === 'socket'),
  ).toBe(false);
  const removed = applyEdit(
    copy,
    doc,
    page.id,
    { type: 'delete', ids: [a.id] },
    now,
  );
  expect(networkPage(removed).connections).toContainEqual(cable);
  expect(networkPage(removed).connections).not.toContainEqual(link);
  expect(() =>
    edit(p, [{ id: a.id, value: { version: 1, ports: [] } }]),
  ).toThrow();
  expect(() =>
    applyEdit(
      copy,
      doc,
      page.id,
      {
        type: 'updateConnection',
        id: link.id,
        source: { nodeId: idMap[a.id] },
        options: readConnection(link),
        style: resolveAppearance(link),
      },
      now,
    ),
  ).toThrow();
  const next = edit(p, [
    { id: link.id, value: null },
    { id: a.id, value: null },
  ]);
  expect(networkCable(networkPage(next).connections[0])).toBeUndefined();
  expect(networkDevice(networkPage(next).nodes[0])).toBeUndefined();
});
test('warn about physical, media, speed, address and rack conflicts without blocking deliberate exceptions', () => {
  const p = wired(),
    page = networkPage(p);
  const a = page.nodes[0],
    b = page.nodes[5],
    c = page.connections[1];
  c.targetId = a.id;
  const d = networkDevice(a)!;
  const next = edit(p, [
    {
      id: b.id,
      value: {
        ...d,
        ip: '192.0.2.1/28',
        vlan: 2,
        unit: 6,
        mac: '00-11-22-33-44-55',
      },
    },
    {
      id: c.id,
      value: { version: 1, targetPort: 'p1', medium: 'fiber', speed: 10000 },
    },
  ]);
  expect(
    new Set(networkWarnings(networkPage(next)).map((w) => w.problem)),
  ).toEqual(
    new Set(['socket', 'medium', 'speed', 'vlan', 'mac', 'address', 'rack']),
  );
  const fixed = edit(next, [
    { id: b.id, value: networkDevice(b)! },
    { id: c.id, value: { version: 1, targetPort: 'p2' } },
  ]);
  expect(networkWarnings(networkPage(fixed))).toEqual([]);
});
test('reject invalid addresses, references, versions, duplicate IDs and missing required feature', () => {
  const p = wired(),
    page = networkPage(p),
    device = page.nodes[0];
  for (const patch of [
    { ip: '192.0.2.256' },
    { ip: 'fe80::/129' },
    { ip: '192.0.2.1/33' },
    { mac: '00:11-22:33:44:55' },
    { vlan: 4095 },
    { unit: 100, height: 2 },
    { version: 2 },
    {
      ports: [
        { id: 'p1', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    },
    {
      ports: [
        { id: 'p1', name: 'A' },
        { id: 'p2', name: 'a' },
      ],
    },
  ])
    expect(() =>
      edit(p, [
        { id: device.id, value: { ...networkDevice(device)!, ...patch } },
      ]),
    ).toThrow();
  expect(() =>
    edit(p, [
      {
        id: page.connections[0].id,
        value: { version: 1, sourcePort: 'missing' },
      },
    ]),
  ).toThrow();
  expect(validNetworkPage(page)).toBe(true);
  p.manifest.requiredFeatures = p.manifest.requiredFeatures.filter(
    (f) => f !== NETWORK_FEATURE,
  );
  expect(() => validateProject(p)).toThrow();
  device.extensions[NETWORK_KEY] = null;
  expect(validNetworkPage(page)).toBe(false);
});
test('keep custom devices portable and enforce layer permissions at both cable ends', () => {
  const p = wired(),
    page = networkPage(p),
    doc = p.documents[0].id;
  page.nodes[0].kind = 'rectangle';
  validateProject(p);
  expect(() => exportPageCode(pageCode(page), id, now)).not.toThrow();
  for (const flags of [{ locked: true }, { visible: false }]) {
    const layer = { ...page.layers[0], ...flags, id: id() };
    page.layers.push(layer);
    page.nodes[0].layerId = layer.id;
    for (const value of [null, { version: 1, speed: 5 }]) {
      expect(() => edit(p, [{ id: page.connections[0].id, value }])).toThrow();
      const base = pageCode(page),
        source = JSON.parse(base.text);
      source.connections[0].network = value;
      expect(() =>
        applyPageCode(p, doc, base, JSON.stringify(source), id, now),
      ).toThrow();
    }
  }
});
test('parallel links on the same pair of anchors can have different physical ends in either direction', () => {
  const project = wired(),
    page = networkPage(project),
    doc = project.documents[0].id;
  const base = pageCode(page),
    data = JSON.parse(base.text);
  const old = data.connections[0];
  const fresh = {
    ...old,
    id: 'second',
    network: { version: 1, sourcePort: 'p2', targetPort: 'p1' },
  };
  data.connections.push(fresh);
  const next = applyPageCode(
    project,
    doc,
    base,
    JSON.stringify(data),
    id,
    now,
  ).next;
  expect(networkPage(next).connections).toHaveLength(4);
  expect(() =>
    exportPageCode(pageCode(networkPage(next)), id, now),
  ).not.toThrow();
  const reverse = {
    ...fresh,
    id: 'reverse',
    from: old.to,
    to: old.from,
    network: { version: 1, sourcePort: 'p1', targetPort: 'p2' },
  };
  data.connections.push(reverse);
  expect(() =>
    applyPageCode(project, doc, base, JSON.stringify(data), id, now),
  ).toThrow();
  reverse.network.sourcePort = 'p2';
  expect(() =>
    applyPageCode(project, doc, base, JSON.stringify(data), id, now),
  ).not.toThrow();
});
test('network-only changes respect the source edit budget and a reverted typing group removes its flag', () => {
  const project = campusNetwork(),
    page = networkPage(project),
    doc = project.documents[0].id;
  const history = new StudioHistory();
  const base = pageCode(page),
    data = JSON.parse(base.text);
  data.shapes[0].network = { version: 1, ports: [] };
  const added = history.pageCode(
    project,
    doc,
    base,
    JSON.stringify(data),
    id,
    now,
    'typing',
  );
  data.shapes[0].network = null;
  const back = history.pageCode(
    added.project,
    doc,
    added.code,
    JSON.stringify(data),
    id,
    now,
    'typing',
  );
  expect(history.status().undo).toBe(0);
  expect(back.project.manifest.requiredFeatures).toEqual(
    project.manifest.requiredFeatures,
  );
  for (let i = 0; i < 60; i++) page.nodes.push({ ...page.nodes[0], id: id() });
  validateProject(project);
  const numerous = pageCode(page),
    edit = JSON.parse(numerous.text);
  for (const n of edit.shapes) n.network = { version: 1, ports: [] };
  expect(() =>
    applyPageCode(project, doc, numerous, JSON.stringify(edit), id, now),
  ).toThrow();
});
test('imported loops compare both orientations when a port change would duplicate a path', async () => {
  const project = wired();
  const page = networkPage(project);
  const device = page.nodes[0];
  networkDevice(device)!.ports.push({ id: 'p3', name: 'LAN 2' });
  const first = page.connections[0];
  first.targetId = first.sourceId;
  first.waypoints = [
    { x: 150, y: 30 },
    { x: 150, y: 60 },
  ];
  const sockets = { version: 1, sourcePort: 'p1', targetPort: 'p2' };
  first.extensions[NETWORK_KEY] = sockets;
  const second = structuredClone(first);
  second.id = id();
  second.extensions[NETWORK_KEY] = { ...sockets, targetPort: 'p3' };
  page.connections.push(second);
  validateProject(project);
  const change = (sourcePort: string, targetPort: string) =>
    edit(project, [
      { id: second.id, value: { version: 1, sourcePort, targetPort } },
    ]);
  expect(() => change('p1', 'p2')).toThrow(/duplicate/);
  const distinct = change('p3', 'p2');
  const saved = await importProject(await exportProject(distinct));
  expect(networkCable(networkPage(saved).connections.at(-1)!)).toMatchObject({
    sourcePort: 'p3',
    targetPort: 'p2',
  });
  second.waypoints.reverse();
  expect(() => change('p2', 'p1')).toThrow(/duplicate/);
  // The same port order on the reversed bends follows a different route.
  expect(() => change('p1', 'p2')).not.toThrow();
});
test('keep different parallel paths portable when assigning sockets or changing routing', () => {
  const project = wired(),
    page = networkPage(project),
    first = page.connections[0],
    parallel = structuredClone(first);
  parallel.id = id();
  parallel.extensions[NETWORK_KEY] = {
    ...networkCable(first)!,
    sourcePort: 'p2',
  };
  page.connections.push(parallel);
  expect(() =>
    edit(project, [{ id: parallel.id, value: networkCable(first)! }]),
  ).toThrow();
  expect(() =>
    edit(project, [
      { id: first.id, value: null },
      { id: parallel.id, value: null },
    ]),
  ).toThrow();
  parallel.waypoints = [
    { x: 190, y: 12 },
    { x: 280, y: 210 },
  ];
  const bent = edit(project, [
    { id: parallel.id, value: networkCable(first)! },
  ]);
  expect(() =>
    exportPageCode(pageCode(networkPage(bent)), id, now),
  ).not.toThrow();
  parallel.waypoints = [];
  const swapped = edit(project, [
    { id: first.id, value: networkCable(parallel)! },
    { id: parallel.id, value: networkCable(first)! },
  ]);
  expect(() =>
    exportPageCode(pageCode(networkPage(swapped)), id, now),
  ).not.toThrow();
  for (const node of page.nodes) delete node.extensions[NETWORK_KEY];
  for (const e of page.connections) delete e.extensions[NETWORK_KEY];
  parallel.extensions['org.koxora.connection'] = {
    version: 1,
    routing: 'orthogonal',
  };
  const preview = previewNetwork(project, page, { ids: [], orthogonal: true })!;
  expect(readConnection(preview.page.connections[0]).routing).toBe('straight');
  expect(() => exportPageCode(pageCode(preview.page), id, now)).not.toThrow();
});
