import { createProject, type Page } from '@koxora/project';
import { arrangeAssistantNetwork } from './assistant-network';
import { edgeLimit, nodeLimit } from './diagram-model';
import { importPageCode, pageCode } from './page-code';
import { buildScene } from './scene';
import { shapeKinds } from './shapes';
import { fitBounds, intersects, visibleBounds } from './viewport';

export const nativePageFields = [
  'title',
  'format',
  'layers',
  'shapes',
  'connections',
];
const kinds = new Set<string>(shapeKinds);
type Row = Record<string, unknown>;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid assistant page');
}

function row(value: unknown, fields: string[]): asserts value is Row {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every((key) => fields.includes(key)));
}

function label(value: unknown) {
  check(
    typeof value === 'string' &&
      value.length <= 4096 &&
      !/[\u202a-\u202e\u2066-\u2069]/u.test(value),
  );
}

function appearance(value: unknown) {
  if (value === undefined) return;
  row(value, [
    'fill',
    'stroke',
    'strokeWidth',
    'textColor',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'textDecoration',
    'align',
    'labelPosition',
    'deviceStyle',
    'cornerRadius',
  ]);
  for (const key of ['stroke', 'fill', 'textColor']) {
    const color = value[key];
    if (color === undefined || (key === 'textColor' && color === 'auto'))
      continue;
    check(typeof color === 'string' && /^#[a-fA-F0-9]{6}$/.test(color));
  }
  if (value.strokeWidth !== undefined)
    check(typeof value.strokeWidth === 'number' && value.strokeWidth >= 1);
}

// Only the self-contained, visible, editable subset of page JSON is exposed
// to providers. The normal page importer checks geometry, ports, references
// and styles and replaces every page-local alias with a fresh identity.
export function compileAssistantJson(
  input: Row,
  title: string,
  makeId: () => string,
  now: string,
) {
  const { layers, shapes, connections } = input;
  check(Array.isArray(layers) && layers.length > 0 && layers.length <= 256);
  check(
    Array.isArray(shapes) && shapes.length > 0 && shapes.length <= nodeLimit,
  );
  check(Array.isArray(connections) && connections.length <= edgeLimit);
  const alias = (value: unknown) => {
    check(
      typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(value),
    );
  };
  for (const layer of layers) {
    row(layer, ['id', 'title', 'parent']);
    alias(layer.id);
    label(layer.title);
    check(
      typeof layer.title === 'string' &&
        layer.title.trim() &&
        layer.title.length <= 256 &&
        !/\p{Cc}/u.test(layer.title),
    );
  }
  for (const shape of shapes) {
    row(shape, [
      'id',
      'layer',
      'kind',
      'x',
      'y',
      'width',
      'height',
      'rotation',
      'flipX',
      'flipY',
      'text',
      'style',
      'regions',
    ]);
    alias(shape.id);
    check(typeof shape.kind === 'string' && kinds.has(shape.kind));
    for (const key of ['x', 'y', 'width', 'height']) {
      const n = shape[key];
      check(typeof n === 'number' && Math.abs(n) <= 1000000);
    }
    if (shape.text !== undefined) label(shape.text);
    if (shape.regions !== undefined) {
      check(shape.kind === 'table');
      row(shape.regions, [
        'version',
        'type',
        'cells',
        'headerRow',
        'columnWidths',
        'rowHeights',
      ]);
      check(Array.isArray(shape.regions.cells));
      for (const cells of shape.regions.cells) {
        check(Array.isArray(cells));
        for (const cell of cells) label(cell);
      }
    }
    appearance(shape.style);
  }
  for (const edge of connections) {
    row(edge, [
      'id',
      'layer',
      'from',
      'to',
      'label',
      'arrow',
      'startArrow',
      'routing',
      'lineStyle',
      'sourceMarker',
      'targetMarker',
      'style',
    ]);
    alias(edge.id);
    row(edge.from, ['shape', 'anchor']);
    row(edge.to, ['shape', 'anchor']);
    if (edge.label !== undefined) label(edge.label);
    appearance(edge.style);
  }

  const scratch = createProject(title, makeId, now);
  const doc = scratch.documents[0];
  const imported = importPageCode(
    scratch,
    doc.id,
    pageCode(doc.pages[0]),
    JSON.stringify({ title, layers, shapes, connections, pageId: makeId() }),
    makeId,
    now,
  );
  const page = arrangeAssistantNetwork(imported.documents[0].pages[1]);
  const scene = buildScene(page);
  check(
    scene.nodes.length === shapes.length &&
      scene.nodes.every((node) => node.editable) &&
      scene.connections.length === connections.length &&
      scene.connections.every((edge) => edge.editable),
  );
  const size = { width: 930, height: 620 };
  let camera = fitBounds(scene.bounds, size);
  // Very sparse layouts can hit the minimum zoom with only whitespace
  // in the middle. Preserve all coordinates and open on the first device.
  const visible = visibleBounds(camera, size);
  if (!scene.nodes.some((node) => intersects(node.bounds, visible)))
    camera = fitBounds(scene.nodes[0].bounds, size);
  const framed: Page = {
    ...page,
    viewport: { ...camera, zoom: Math.min(camera.zoom, 1) },
  };
  return { page: framed, requiredFeatures: imported.manifest.requiredFeatures };
}
