import {
  networkCable,
  networkDevice,
  type NetworkPort,
  type Page,
} from '@koxora/project';
import { portSearchKey } from './network-drafts';
import type { networkTargets } from './network-targets';

export interface PortRow {
  deviceId: string;
  name: string;
  port: NetworkPort;
  ends: number;
  reserved: boolean;
  cables: { id: string; name: string; search: string }[];
  fields: string[];
}

// Index editable devices once, then account for every cable end, including
// protected cables. Never index a protected label or its cable number.
export function portRows(
  page: Page,
  targets: ReturnType<typeof networkTargets>,
) {
  const rows: PortRow[] = [];
  const devices = new Map<string, Map<string, PortRow>>();
  for (const node of page.nodes) {
    if (!targets.items.has(node.id)) continue;
    const profile = networkDevice(node);
    if (!profile?.ports.length) continue;
    const name = targets.names.get(node.id)!;
    const label =
      typeof node.content.text === 'string' && node.content.text.trim();
    const device = portSearchKey(label || name);
    const ports = new Map<string, PortRow>();
    devices.set(node.id, ports);
    for (const port of profile.ports) {
      const row: PortRow = {
        deviceId: node.id,
        name,
        port,
        ends: 0,
        reserved: false,
        cables: [],
        fields: [
          device,
          portSearchKey(port.name),
          portSearchKey(port.patch ?? ''),
        ],
      };
      rows.push(row);
      ports.set(port.id, row);
    }
  }
  for (const edge of page.connections) {
    const cable = networkCable(edge);
    if (!cable) continue;
    for (const [device, socket] of [
      [edge.sourceId, cable.sourcePort],
      [edge.targetId, cable.targetPort],
    ]) {
      if (!device || !socket) continue;
      const row = devices.get(device)?.get(socket);
      if (!row) continue;
      row.ends++;
      if (!targets.items.has(edge.id)) row.reserved = true;
      // Both ends of a loop can share a socket. Offer a single jump.
      else if (row.cables.at(-1)?.id !== edge.id) {
        const name = targets.cableNames.get(edge.id)!;
        row.cables.push({ id: edge.id, name, search: portSearchKey(name) });
      }
    }
  }
  return rows;
}

export const portStates = [
  'allPorts',
  'freePorts',
  'occupiedPorts',
  'sharedPorts',
] as const;
export type PortState = (typeof portStates)[number];
export type PortMedium = 'allMedia' | NonNullable<NetworkPort['medium']>;

function cableMatch(term: string) {
  const number = /^#\d+$/.test(term);
  return ({ name, search }: PortRow['cables'][number]) =>
    number
      ? name === term || name.startsWith(term + ' · ')
      : search.includes(term);
}

// A crowded port initially shows two cable buttons. Keep direct search
// hits above the disclosure without changing which cables occupy the port.
export function orderedCables(cables: PortRow['cables'], query: string) {
  if (cables.length <= 2 || !query.trim()) return cables;
  const matches = cableMatch(portSearchKey(query.trim()));
  const first: PortRow['cables'] = [];
  const rest: PortRow['cables'] = [];
  for (const cable of cables) (matches(cable) ? first : rest).push(cable);
  return first.concat(rest);
}

export function filterPorts(
  rows: PortRow[],
  query: string,
  state: PortState,
  medium: PortMedium,
) {
  const term = portSearchKey(query.trim());
  const number = /^#\d+$/.test(term);
  const match = cableMatch(term);
  return rows.filter((row) => {
    if (medium !== 'allMedia' && row.port.medium !== medium) return false;
    if (state === 'freePorts' && row.ends) return false;
    if (state === 'occupiedPorts' && !row.ends) return false;
    if (state === 'sharedPorts' && row.ends < 2) return false;
    return (
      !term ||
      (!number && row.fields.some((value) => value.includes(term))) ||
      row.cables.some(match)
    );
  });
}
