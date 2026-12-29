import type { Point } from './viewport';
import {
  networkCable,
  type Connection,
  type Page,
  type CableNetwork,
} from '@koxora/project';
import { readConnection, type ConnectionOptions } from './connections';
function sameAnchor(
  a: ConnectionOptions['sourceAnchor'],
  b: ConnectionOptions['sourceAnchor'],
) {
  return (
    a === b ||
    (typeof a === 'object' &&
      typeof b === 'object' &&
      a.x === b.x &&
      a.y === b.y)
  );
}
// Compare the port and effective marker at each physical end. A start arrow
// drawn backwards has the same direction as a forward end arrow.
export function sameConnection(
  edge: Connection,
  source: string,
  target: string,
  requested: ReturnType<typeof readConnection>,
  waypoints: readonly Point[],
  cable?: CableNetwork,
) {
  const forward = edge.sourceId === source && edge.targetId === target;
  const reverse = edge.sourceId === target && edge.targetId === source;
  if (!forward && !reverse) return false;
  const existing = networkCable(edge);
  const stored = readConnection(edge);
  if (
    edge.waypoints.length !== waypoints.length ||
    stored.routing !== requested.routing ||
    (stored.routing === 'curved' &&
      waypoints.length === 2 &&
      stored.cubicControls !== requested.cubicControls) ||
    (stored.lineStyle ?? 'solid') !== (requested.lineStyle ?? 'solid') ||
    stored.label !== requested.label
  )
    return false;
  const start = (value: ConnectionOptions) =>
    value.sourceMarker ?? (value.startArrow ? 'arrow' : 'none');
  const end = (value: ConnectionOptions) =>
    value.targetMarker ?? (value.arrow ? 'arrow' : 'none');
  // Both endpoint orders match the device IDs of an imported loop. Keep
  // sockets, markers, anchors and bends together when comparing each order.
  const matches = (flipped: boolean) =>
    cable?.sourcePort ===
      (flipped ? existing?.targetPort : existing?.sourcePort) &&
    cable?.targetPort ===
      (flipped ? existing?.sourcePort : existing?.targetPort) &&
    sameAnchor(
      requested.sourceAnchor,
      flipped ? stored.targetAnchor : stored.sourceAnchor,
    ) &&
    sameAnchor(
      requested.targetAnchor,
      flipped ? stored.sourceAnchor : stored.targetAnchor,
    ) &&
    start(requested) === (flipped ? end(stored) : start(stored)) &&
    end(requested) === (flipped ? start(stored) : end(stored)) &&
    edge.waypoints.every(({ x, y }, index) => {
      const point = waypoints[flipped ? waypoints.length - 1 - index : index];
      return x === point.x && y === point.y;
    });
  return (forward && matches(false)) || (reverse && matches(true));
}

// Compare against the final batch so a socket swap stays atomic. Imported
// parallel paths remain editable until their identifying details change.
export function duplicatesNetworkPath(base: Page, connections: Connection[]) {
  return connections.some((edge, i) => {
    const previous = base.connections[i];
    const { sourceId, targetId, waypoints } = edge;
    if (previous === edge || !sourceId || !targetId) return false;
    const cable = networkCable(edge),
      options = readConnection(edge);
    if (sameConnection(previous, sourceId, targetId, options, waypoints, cable))
      return false;
    return connections.some(
      (other, j) =>
        other.id !== edge.id &&
        edge.layerId === other.layerId &&
        sameConnection(other, sourceId, targetId, options, waypoints, cable) &&
        !sameConnection(
          base.connections[j],
          sourceId,
          targetId,
          readConnection(previous),
          previous.waypoints,
          networkCable(previous),
        ),
    );
  });
}
