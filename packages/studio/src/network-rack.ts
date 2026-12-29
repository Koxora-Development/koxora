import {
  MAX_RACK_UNITS,
  networkDevice,
  rackKey,
  validRackPosition,
  type DeviceNetwork,
  type Node,
} from '@koxora/project';

type Placement = Pick<DeviceNetwork, 'rack' | 'unit' | 'height'>;

export function rackNames(
  nodes: Node[],
  editable: ReadonlyMap<string, unknown>,
) {
  const names = new Map<string, string>();
  for (const n of nodes) {
    const rack = networkDevice(n)?.rack;
    if (!editable.has(n.id) || !rack || !validRackPosition({ rack })) continue;
    const key = rackKey(rack);
    if (!names.has(key)) names.set(key, rack);
  }
  return [...names.values()];
}

// A range ends at every device boundary. Keep even a page of overlapping
// devices bounded to two example names per range and an exact count.
type Band = {
  low: number;
  high: number;
  count: number;
  occupants: string[];
  selected: boolean;
};

export function rackPlan(
  nodes: Node[],
  id: string,
  draft: Placement,
  limit: number,
) {
  const { rack, unit, height = 1 } = draft;
  if (!rack || !validRackPosition({ rack }))
    return { error: 'network.rackNameHelp' } as const;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_RACK_UNITS ||
    !validRackPosition({ rack, unit: 1, height }) ||
    height > limit
  )
    return { error: 'network.rackSizeHelp' } as const;

  const key = rackKey(rack);
  const slots = Array.from({ length: limit }, () => ({
    boundary: false,
    count: 0,
    occupants: [] as string[],
    selected: false,
  }));
  let outside = false;
  function mark(start: number, end: number, owner: string) {
    if (end > limit) outside = true;
    if (start > limit) return;
    slots[start - 1].boundary = true;
    if (end < limit) slots[end].boundary = true;
    for (let u = start; u <= Math.min(end, limit); u++) {
      const slot = slots[u - 1];
      if (owner === id) slot.selected = true;
      else {
        slot.count++;
        if (slot.occupants.length < 2) slot.occupants.push(owner);
      }
    }
  }
  for (const n of nodes) {
    if (n.id === id) continue;
    const device = networkDevice(n);
    if (!device?.rack || rackKey(device.rack) !== key) continue;
    // A partially typed number on another device must never look like free space.
    if (!validRackPosition(device))
      return { error: 'network.rackPeerInvalid' } as const;
    if (device.unit !== undefined)
      mark(device.unit, device.unit + (device.height ?? 1) - 1, n.id);
  }

  const placed =
    unit !== undefined &&
    validRackPosition(draft) &&
    unit + height - 1 <= limit;
  if (placed) mark(unit, unit + height - 1, id);
  const bands: Band[] = [];
  let free = 0,
    conflicts = 0,
    run = 0;
  let first: number | undefined;
  let overlap = false;
  for (const [i, slot] of slots.entries()) {
    // When moving the selected device its own old and preview positions
    // are both available. Count the preview just once in the totals.
    run = slot.count ? 0 : run + 1;
    if (run === height && first === undefined) first = i + 2 - height;
    const occupied = slot.count + Number(slot.selected);
    if (!occupied) free++;
    if (occupied > 1) conflicts++;
    if (slot.selected && slot.count) overlap = true;
    if (!i || slot.boundary) {
      bands.push({
        low: i + 1,
        high: i + 1,
        count: slot.count,
        occupants: slot.occupants,
        selected: slot.selected,
      });
    } else bands[bands.length - 1].high = i + 1;
  }
  return {
    bands: bands.reverse(),
    free,
    conflicts,
    first,
    placed,
    overlap,
    outside,
  };
}
