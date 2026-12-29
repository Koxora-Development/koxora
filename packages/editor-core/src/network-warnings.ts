import {
  networkAddress,
  networkCable,
  networkDevice,
  rackKey,
  type Page,
} from '@koxora/project';

type Problem =
  'socket' | 'medium' | 'speed' | 'vlan' | 'address' | 'mac' | 'rack';
export type NetworkWarning = {
  problem: Problem;
  items: string[];
  port?: string;
};
// Advisory checks on a validated page. A shared geometric anchor, a trunk
// joining VLANs or intentional addressing in separate networks are all legal.
export function networkWarnings(page: Page) {
  const devices = new Map(page.nodes.map((n) => [n.id, networkDevice(n)]));
  const warnings: NetworkWarning[] = [];
  const owners = new Map<string, string>();
  const pairs = new Set<string>();
  function claim(problem: Problem, key: string, id: string, port?: string) {
    const token = problem + '|' + key;
    const previous = owners.get(token);
    if (previous) {
      if (problem === 'rack') {
        const pair = previous + '|' + id;
        if (pairs.has(pair)) return;
        pairs.add(pair);
      }
      warnings.push({ problem, items: [previous, id], port });
    } else owners.set(token, id);
  }
  for (const [id, d] of devices) {
    if (d?.ip) claim('address', networkAddress(d.ip)!, id);
    if (d?.mac) claim('mac', d.mac.toLowerCase().replaceAll('-', ':'), id);
    if (d?.rack && d.unit) {
      const rack = rackKey(d.rack);
      for (let u = d.unit; u < d.unit + (d.height ?? 1); u++) {
        const key = rack + '|' + u;
        claim('rack', key, id);
      }
    }
  }
  for (const edge of page.connections) {
    const cable = networkCable(edge);
    const ports = ['source', 'target'].map((side) => {
      const first = side === 'source';
      const node = first ? edge.sourceId : edge.targetId;
      const port = first ? cable?.sourcePort : cable?.targetPort;
      if (!node || !port) return;
      const socket = devices.get(node)?.ports.find((s) => s.id === port);
      if (socket) claim('socket', node + '|' + port, edge.id, socket.name);
      return socket;
    });
    const media = new Set(
      [cable, ...ports].flatMap((p) => (p?.medium ? [p.medium] : [])),
    );
    if (media.size > 1) warnings.push({ problem: 'medium', items: [edge.id] });
    if (
      (cable?.speed && ports.some((p) => p?.speed && p.speed < cable.speed!)) ||
      (media.has('power') && [cable, ...ports].some((p) => p?.speed))
    )
      warnings.push({ problem: 'speed', items: [edge.id] });
    const a = devices.get(edge.sourceId ?? '')?.vlan,
      b = devices.get(edge.targetId ?? '')?.vlan;
    if (a && b && a !== b) warnings.push({ problem: 'vlan', items: [edge.id] });
  }
  return warnings;
}
