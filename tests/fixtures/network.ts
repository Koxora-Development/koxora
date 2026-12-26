import { createProject, type Project } from '../../packages/project/src/index';
import { applyPageCode, pageCode } from '../../packages/editor-core/src/index';
export const networkTime = '2026-12-25T18:00:00.000Z';
export const networkPage = (p: Project) => p.documents[0].pages[0];
export function campusNetwork() {
  const id = () => crypto.randomUUID();
  const project = createProject('Campus', id, networkTime);
  const page = networkPage(project),
    base = pageCode(page);
  const json = JSON.parse(base.text),
    layer = json.layers[0].id;
  for (const building of ['West', 'East']) {
    for (let floor = 1; floor <= 3; floor++) {
      const name = building + floor;
      json.shapes.push({
        id: name,
        kind:
          floor === 1
            ? 'isometric-router'
            : floor === 2
              ? 'isometric-switch'
              : 'isometric-access-point',
        text: building + ' · ' + floor,
        layer,
        x: building === 'West' ? 0 : 460,
        y: (floor - 1) * 180,
        width: 130,
        height: 90,
        rotation: 0,
        style: { labelPosition: 'below' },
      });
    }
  }
  json.connections = [
    ['West1', 'East3'],
    ['West3', 'East1'],
    ['West2', 'East2'],
  ].map(([a, b], i) => ({
    id: 'cable' + i,
    layer,
    from: { shape: a },
    to: { shape: b },
    arrow: false,
  }));
  return applyPageCode(
    project,
    project.documents[0].id,
    base,
    JSON.stringify(json),
    id,
    networkTime,
  ).next;
}
