import {
  MAX_NETWORK_PORTS,
  validNetworkPortDetails,
  type LinkDetails,
  type NetworkPort,
} from '@koxora/project';

export function change<T extends object>(
  value: T,
  key: keyof T,
  raw: string,
  number = false,
): T {
  const next = { ...value };
  if (raw === '') delete next[key];
  // Keep incomplete numeric input across item changes. Validation refuses
  // non-integer drafts and only the empty string explicitly clears a value.
  else
    Object.assign(next, {
      [key]: number && /^\d{1,9}$/.test(raw) ? Number(raw) : raw,
    });
  return next;
}

// Increment just the trailing decimal number. Keep rack and switch numbers
// in the prefix and preserve leading zeros, even beyond safe JS integers.
function numbered(first: string) {
  if (first.length > 80) return;
  const suffix = /[0-9]+$/.exec(first);
  if (!suffix) return;
  const prefix = first.slice(0, suffix.index);
  const start = BigInt(suffix[0]);
  return (i: number) =>
    prefix + String(start + BigInt(i)).padStart(suffix[0].length, '0');
}

export type PortDraft = Omit<NetworkPort, 'id'>;

export function portSearchKey(value: string) {
  return value.normalize('NFC').toLowerCase();
}

/** No identities or assignments until the entire series has been reviewed. */
export function portSeries(
  existing: readonly NetworkPort[],
  first: string,
  mapping: string,
  count: string,
  link: LinkDetails,
) {
  const size = Number(count);
  if (
    !/^[0-9]{1,3}$/.test(count) ||
    size < 1 ||
    size > MAX_NETWORK_PORTS - existing.length
  )
    return { error: 'network.seriesLimit' } as const;
  const name = numbered(first);
  const patch = numbered(mapping);
  if (!name || (mapping && !patch))
    return { error: 'network.seriesNumber' } as const;
  const names = new Set(existing.map((port) => portSearchKey(port.name)));
  const ports: PortDraft[] = [];
  for (let i = 0; i < size; i++) {
    const port = { ...link, name: name(i), ...(patch && { patch: patch(i) }) };
    if (!validNetworkPortDetails(port))
      return { error: 'network.seriesInvalid' } as const;
    if (names.has(portSearchKey(port.name)))
      return { error: 'network.seriesDuplicate', name: port.name } as const;
    ports.push(port);
  }
  return { ports } as const;
}

// The archive format predates normalized name matching. Do not block unrelated
// edits to an older project with two canonically equivalent spellings.
export function invalidPortIds(
  ports: NetworkPort[],
  original: NetworkPort[] = [],
) {
  const saved = new Map(original.map((p) => [p.id, p.name]));
  const groups = new Map<string, NetworkPort[]>();
  const invalid = new Set<string>();
  for (const port of ports) {
    if (!validNetworkPortDetails(port)) invalid.add(port.id);
    const key = portSearchKey(port.name);
    const group = groups.get(key);
    if (group) group.push(port);
    else groups.set(key, [port]);
  }
  for (const group of groups.values()) {
    if (group.length > 1 && group.some((p) => saved.get(p.id) !== p.name))
      for (const p of group) invalid.add(p.id);
  }
  return invalid;
}
