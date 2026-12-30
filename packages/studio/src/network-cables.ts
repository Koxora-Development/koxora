import { networkCable, networkDevice, type Page } from '@koxora/project';
import type { NetworkWarning } from '@koxora/editor-core';
import { portSearchKey } from './network-drafts';
import type { networkTargets } from './network-targets';

// Read the draft for assignments, but keep the same numbering and editability
// as the enclosing picker. A port ID is only meaningful on its own device.
export function cableRows(
  page: Page,
  targets: ReturnType<typeof networkTargets>,
  warnings: NetworkWarning[],
) {
  const devices = new Map(
    page.nodes
      .filter((n) => targets.items.has(n.id))
      .map((n) => {
        const name = targets.names.get(n.id)!;
        const label =
          typeof n.content.text === 'string' && n.content.text.trim();
        const ports = new Map(networkDevice(n)?.ports.map((p) => [p.id, p]));
        return [n.id, { name, search: portSearchKey(label || name), ports }];
      }),
  );
  function endpoint(id?: string, socket?: string) {
    if (!id) return;
    const device = devices.get(id);
    if (!device) return;
    const port = socket ? device.ports.get(socket) : undefined;
    return {
      id,
      name: device.name,
      port,
      fields: [
        device.search,
        portSearchKey(port?.name ?? ''),
        portSearchKey(port?.patch ?? ''),
      ],
    };
  }
  const problems = new Map<string, Set<NetworkWarning['problem']>>();
  for (const { items, problem } of warnings) {
    for (const id of items) {
      if (!problems.has(id)) problems.set(id, new Set());
      problems.get(id)!.add(problem);
    }
  }
  return page.connections
    .filter((edge) => targets.items.has(edge.id))
    .map((edge) => {
      const cable = networkCable(edge);
      const name = targets.cableNames.get(edge.id)!;
      const source = endpoint(edge.sourceId, cable?.sourcePort);
      const target = endpoint(edge.targetId, cable?.targetPort);
      return {
        id: edge.id,
        name,
        cable,
        source,
        target,
        problems: [...(problems.get(edge.id) ?? [])],
        fields: [
          portSearchKey(name),
          ...(source?.fields ?? []),
          ...(target?.fields ?? []),
        ],
      };
    });
}

export type CableFilter = 'allCables' | 'missingPorts' | 'cableWarnings';
export function filterCables(
  rows: ReturnType<typeof cableRows>,
  query: string,
  filter: CableFilter,
) {
  const term = portSearchKey(query.trim());
  const number = /^#\d+$/.test(term);
  return rows.filter((row) => {
    if (filter === 'missingPorts' && row.source?.port && row.target?.port)
      return false;
    if (filter === 'cableWarnings' && !row.problems.length) return false;
    if (number) return row.name === term || row.name.startsWith(term + ' · ');
    return !term || row.fields.some((value) => value.includes(term));
  });
}
