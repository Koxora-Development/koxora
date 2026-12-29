import { locales, type MessageKey } from '@koxora/i18n';
import {
  networkCable,
  networkDevice,
  type Connection,
  type Node,
  type Page,
} from '@koxora/project';
import {
  buildScene,
  isNetworkDevice,
  readConnection,
  supportsLabelPosition,
} from '@koxora/editor-core';

type Item = Node | Connection;

// Keep previews short while allowing a search to find the full cable label.
export function shortCableName(name: string) {
  return name.length > 110 ? name.slice(0, 109) + '…' : name;
}

/** Freeze the menu order for the lifetime of the dialog. Editing a shape or
 * assigning its first port must not move either endpoint under the cursor. */
export function networkTargets(base: Page, t: (key: MessageKey) => string) {
  const scene = buildScene(base);
  const editable = new Set(
    [...scene.nodes, ...scene.connections]
      .filter((item) => item.editable)
      .map((item) => item.id),
  );
  const names = new Map<string, string>();
  const cableNames = new Map<string, string>();
  const devices = new Set<string>();
  const shapes = new Set<string>();
  for (const [i, node] of base.nodes.entries()) {
    const name =
      (typeof node.content.text === 'string' && node.content.text.trim()) ||
      (Object.hasOwn(locales.en.messages, 'shape.' + node.kind)
        ? t(('shape.' + node.kind) as MessageKey)
        : node.kind);
    names.set(node.id, i + 1 + ' · ' + name.slice(0, 120));
    if (isNetworkDevice(node.kind) || networkDevice(node)) devices.add(node.id);
    else if (supportsLabelPosition(node.kind)) shapes.add(node.id);
  }
  const cables: Connection[] = [];
  const connections: Connection[] = [];
  for (const [i, edge] of base.connections.entries()) {
    const { sourceId = '', targetId = '' } = edge;
    const text = readConnection(edge).label;
    const number = '#' + (i + 1);
    cableNames.set(
      edge.id,
      number + (text && editable.has(edge.id) ? ' · ' + text : ''),
    );
    names.set(
      edge.id,
      number +
        ' · ' +
        (names.get(sourceId) ?? '—') +
        ' → ' +
        (names.get(targetId) ?? '—') +
        (text ? ' · ' + text.slice(0, 100) : ''),
    );
    if (devices.has(sourceId) || devices.has(targetId) || networkCable(edge))
      cables.push(edge);
    else if (shapes.has(sourceId) || shapes.has(targetId))
      connections.push(edge);
  }

  const groups: { label: MessageKey; items: Item[] }[] = [];
  const items = new Map<string, Item>();
  function group(label: MessageKey, candidates: Item[]) {
    const available = candidates.filter((item) => editable.has(item.id));
    if (!available.length) return;
    groups.push({ label, items: available });
    for (const item of available) items.set(item.id, item);
  }
  group(
    'palette.category.devices',
    base.nodes.filter((n) => devices.has(n.id)),
  );
  group('network.cables', cables);
  group(
    'network.otherShapes',
    base.nodes.filter((n) => shapes.has(n.id)),
  );
  group('network.otherConnections', connections);
  return { names, cableNames, groups, items, shapes };
}

export type SocketKey = 'sourcePort' | 'targetPort';

/** Resolve both ends independently, even on a loop. A locked or hidden
 * cable can reserve a socket but can never be rewired from a device. */
export function deviceWiring(
  nodeId: string,
  connections: Connection[],
  targets: ReturnType<typeof networkTargets>,
) {
  const used = new Map<string, string[]>();
  const rows: { edge: Connection; socket: SocketKey }[] = [];
  for (const edge of connections) {
    for (const socket of ['sourcePort', 'targetPort'] as const) {
      if (nodeId !== (socket === 'sourcePort' ? edge.sourceId : edge.targetId))
        continue;
      const port = networkCable(edge)?.[socket];
      if (port) {
        const names = used.get(port) ?? [];
        names.push(targets.cableNames.get(edge.id)!);
        used.set(port, names);
      }
      if (targets.items.has(edge.id)) rows.push({ edge, socket });
    }
  }
  return { rows, used };
}
