import { createProject } from '../../packages/project/src/index';
import { applyPageCode, pageCode } from '../../packages/editor-core/src/index';
import { networkPage, networkTime } from './network';

// Two units of the server deliberately overlap the switch. U4–5 are too
// short for the server. U8–10 fit exactly, even with the protected reserve.
export function equipmentRack() {
  const id = () => crypto.randomUUID();
  const project = createProject('Rack West', id, networkTime);
  const page = networkPage(project);
  const base = pageCode(page);
  const code = JSON.parse(base.text);
  const layer = code.layers[0].id;
  code.shapes = [
    ['server', 'Server A', 5, 3, 0, 0],
    ['switch', 'Core', 6, 2, 280, 0],
    ['nas', 'Backup', 11, 2, 560, 0],
    ['ups', 'UPS', 1, 3, 0, 210],
    ['patch-panel', 'Panel', 16, 1, 280, 210],
    ['firewall', 'Firewall', 1, 2, 560, 210],
    ['storage-array', 'Protected reserve', 13, 2, 280, 420],
  ].map(([kind, text, unit, height, x, y], i) => ({
    id: 'device' + i,
    kind: 'isometric-' + kind,
    text,
    layer,
    x,
    y,
    width: 150,
    height: 104,
    rotation: 0,
    style: { labelPosition: 'below' },
    network: {
      version: 1,
      rack: i === 5 ? 'East' : 'West',
      unit,
      height,
      ports:
        i === 0
          ? [{ id: 'p1', name: 'SFP+ 1' }]
          : i === 1
            ? [{ id: 'p2', name: 'LAN 01', patch: 'PP-A-101' }]
            : [],
      ...(i === 0 && { pinned: true, ip: '192.0.2.10/24' }),
    },
  }));
  code.connections = [
    [0, 1],
    [1, 2],
    [1, 4],
    [4, 5],
  ].map(([from, to], i) => ({
    id: 'cable' + i,
    layer,
    from: { shape: 'device' + from },
    to: { shape: 'device' + to },
    arrow: false,
    ...(i === 0 && {
      network: { version: 1, sourcePort: 'p1', targetPort: 'p2', speed: 10000 },
    }),
  }));
  const result = applyPageCode(
    project,
    project.documents[0].id,
    base,
    JSON.stringify(code),
    id,
    networkTime,
  ).next;
  const drawing = networkPage(result);
  const reserved = {
    ...drawing.layers[0],
    id: id(),
    title: 'Reserve',
    visible: false,
    locked: true,
  };
  drawing.layers.push(reserved);
  drawing.nodes[6].layerId = reserved.id;
  return result;
}
