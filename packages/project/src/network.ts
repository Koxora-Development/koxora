import type { Connection, Json, Node, Page } from './types';

// A physical socket is scoped to its device. Diagram anchors remain independent.
export const NETWORK_KEY = 'org.koxora.network';
export const NETWORK_FEATURE = 'network-ports-v1';
export const networkMedia = ['copper', 'fiber', 'wireless', 'power'] as const;
export type LinkDetails = {
  medium?: (typeof networkMedia)[number];
  speed?: number;
};
export type NetworkPort = LinkDetails & {
  id: string;
  name: string;
  patch?: string;
};
export type DeviceNetwork = {
  version: 1;
  ports: NetworkPort[];
  ip?: string;
  mac?: string;
  vlan?: number;
  rack?: string;
  unit?: number;
  height?: number;
  pinned?: boolean;
};
export type CableNetwork = LinkDetails & {
  version: 1;
  sourcePort?: string;
  targetPort?: string;
};
export const networkDevice = (item: Node) =>
  item.extensions[NETWORK_KEY] as DeviceNetwork | undefined;
export const networkCable = (item: Connection) =>
  item.extensions[NETWORK_KEY] as CableNetwork | undefined;
export const hasNetwork = (page: Page) =>
  page.nodes.some((n) => networkDevice(n) !== undefined) ||
  page.connections.some((e) => networkCable(e) !== undefined);
export const MAX_NETWORK_PORTS = 256;
export const MAX_RACK_UNITS = 100;

export function rackKey(name: string) {
  return name.normalize('NFC').toLowerCase();
}

export function validRackPosition({
  rack,
  unit,
  height,
}: Pick<DeviceNetwork, 'rack' | 'unit' | 'height'>) {
  return (
    (rack === undefined || named(rack)) &&
    (unit === undefined || (!!rack && range(unit, MAX_RACK_UNITS))) &&
    (height === undefined ||
      (unit !== undefined &&
        range(height, MAX_RACK_UNITS) &&
        unit + height - 1 <= MAX_RACK_UNITS))
  );
}

function named(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 80 &&
    value === value.trim() &&
    !/\p{Cc}/u.test(value)
  );
}
function range(n: unknown, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= max;
}
function fields(value: unknown, keys: string[]) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}
function details(value: LinkDetails) {
  return (
    (value.medium === undefined || networkMedia.includes(value.medium)) &&
    (value.speed === undefined || range(value.speed, 100000000))
  );
}
export function validNetworkPortDetails(port: Omit<NetworkPort, 'id'>) {
  return (
    named(port.name) &&
    (port.patch === undefined || named(port.patch)) &&
    details(port)
  );
}
// Only parse address literals. No requests, name resolution or interface access.
export function networkAddress(value: string) {
  if (!named(value)) return;
  const [addr, mask, ...rest] = value.split('/');
  const ipv6 = addr.includes(':');
  if (
    rest.length ||
    (mask !== undefined &&
      (!/^(0|[1-9]\d{0,2})$/.test(mask) || Number(mask) > (ipv6 ? 128 : 32)))
  )
    return;
  if (!ipv6) {
    const parts = addr.split('.');
    if (
      parts.length === 4 &&
      parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) < 256)
    )
      return addr;
  } else if (/^[a-fA-F0-9:.]+$/.test(addr)) {
    try {
      return new URL('http://[' + addr + ']/').hostname;
    } catch {
      return;
    }
  }
}
function validDevice(value: DeviceNetwork) {
  if (
    !fields(value, [
      'version',
      'ports',
      'ip',
      'mac',
      'vlan',
      'rack',
      'unit',
      'height',
      'pinned',
    ]) ||
    value.version !== 1 ||
    (value.ip !== undefined && !networkAddress(value.ip)) ||
    (value.mac !== undefined &&
      (!named(value.mac) ||
        !/^[\da-f]{2}([:-])[\da-f]{2}(?:\1[\da-f]{2}){4}$/i.test(value.mac))) ||
    (value.vlan !== undefined && !range(value.vlan, 4094)) ||
    (value.pinned !== undefined && typeof value.pinned !== 'boolean') ||
    !validRackPosition(value) ||
    !Array.isArray(value.ports) ||
    value.ports.length > MAX_NETWORK_PORTS
  )
    return false;
  const ids = new Set<string>(),
    names = new Set<string>();
  for (const port of value.ports) {
    if (
      !fields(port, ['id', 'name', 'patch', 'medium', 'speed']) ||
      !named(port.id) ||
      !/^[a-zA-Z0-9._-]{1,48}$/.test(port.id) ||
      ids.has(port.id) ||
      !validNetworkPortDetails(port) ||
      names.has(port.name.toLowerCase())
    )
      return false;
    ids.add(port.id);
    names.add(port.name.toLowerCase());
  }
  return true;
}
export function validNetworkPage(page: Page) {
  const sockets = new Map<string, Set<string>>();
  for (const n of page.nodes) {
    const device = networkDevice(n);
    if (device === undefined) continue;
    if (!validDevice(device)) return false;
    sockets.set(n.id, new Set(device.ports.map((port) => port.id)));
  }
  for (const e of page.connections) {
    const cable = networkCable(e);
    if (cable === undefined) continue;
    if (
      !fields(cable, [
        'version',
        'sourcePort',
        'targetPort',
        'medium',
        'speed',
      ]) ||
      cable.version !== 1 ||
      !details(cable) ||
      (cable.sourcePort !== undefined &&
        !sockets.get(e.sourceId ?? '')?.has(cable.sourcePort)) ||
      (cable.targetPort !== undefined &&
        !sockets.get(e.targetId ?? '')?.has(cable.targetPort))
    )
      return false;
  }
  return true;
}
export type NetworkEntry = { id: string; value: Json };
