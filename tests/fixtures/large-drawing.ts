import { createProject } from '../../packages/project/src/index';
import { applyPageCode, pageCode } from '../../packages/editor-core/src/index';
export function largeDrawing(count = 400) {
  const id = () => crypto.randomUUID();
  const time = '2026-12-25T18:00:00.000Z';
  const project = createProject('Technical college', id, time);
  const page = project.documents[0].pages[0];
  const base = pageCode(page);
  const json = JSON.parse(base.text);
  for (let i = 0; i < 2; i++)
    json.shapes.push({
      id: 'shape' + (i + 1),
      kind: i % 2 ? 'isometric-switch' : 'isometric-router',
      text: 'Room ' + (i + 1),
      style: { labelPosition: 'below' },
      layer: json.layers[0].id,
      x: (i % 20) * 240,
      y: Math.floor(i / 20) * 160,
      width: 108,
      height: 80,
      rotation: 0,
    });
  const result = applyPageCode(
    project,
    project.documents[0].id,
    base,
    JSON.stringify(json),
    id,
    time,
  ).next;
  const drawing = result.documents[0].pages[0],
    floor = drawing.layers[0];
  const templates = drawing.nodes.slice();
  drawing.nodes = Array.from({ length: count }, (_, i) => {
    const node = structuredClone(templates[i % 2]);
    node.id = id();
    node.content.text = 'Room ' + (i + 1);
    node.geometry.x = (i % 20) * 240;
    node.geometry.y = Math.floor(i / 20) * 160;
    return node;
  });
  floor.title = 'Ground floor';
  drawing.layers.push(
    ...['Upper floor', 'Protected', 'Hidden'].map((title, i) => ({
      ...floor,
      id: id(),
      title,
      visible: i !== 2,
      locked: i === 1,
    })),
  );
  drawing.nodes.forEach((node, i) => {
    node.layerId =
      drawing.layers[i === 0 ? 2 : i === 1 ? 3 : i < count / 2 ? 0 : 1].id;
  });
  return result;
}
