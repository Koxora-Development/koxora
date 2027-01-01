import type { DrawioStyle } from './drawio-style';
import type { ShapeKind } from './shapes';

const kinds = new Map<string, ShapeKind>([
  ['rectangle', 'rectangle'],
  ['rect', 'rectangle'],
  ['rounded', 'rounded-rectangle'],
  ['text', 'text'],
  ['ellipse', 'ellipse'],
  ['doubleEllipse', 'ellipse'],
  ['rhombus', 'diamond'],
  ['triangle', 'triangle'],
  ['hexagon', 'hexagon'],
  ['parallelogram', 'parallelogram'],
  ['cylinder', 'database'],
  ['cylinder3', 'database'],
  ['database', 'database'],
  ['cloud', 'cloud'],
  ['document', 'document'],
  ['note', 'note'],
  ['note2', 'note'],
  ['process', 'predefined-process'],
  ['manualInput', 'manual-input'],
  ['internalStorage', 'internal-storage'],
  ['offPageConnector', 'offpage'],
  ['trapezoid', 'trapezoid'],
  ['pentagon', 'pentagon'],
  ['octagon', 'octagon'],
  ['step', 'chevron'],
  ['star', 'star-5'],
  ['cross', 'cross'],
  ['callout', 'speech-bubble'],
  ['group', 'rectangle'],
  ['umlActor', 'uml-actor'],
  ['endState', 'uml-final'],
  ['arrow', 'block-arrow-right'],
  ['mxgraph.arrows.arrow_right', 'block-arrow-right'],
  ['mxgraph.arrows.arrow_down', 'block-arrow-down'],
  ['mxgraph.arrows.arrow_left', 'block-arrow-left'],
  ['mxgraph.arrows.arrow_up', 'block-arrow-up'],
  ['mxgraph.arrows.two_way_arrow_horizontal', 'block-arrow-both'],
  ['mxgraph.arrows.two_way_arrow_vertical', 'block-arrow-vertical'],
  ['mxgraph.arrows2.arrow', 'block-arrow-right'],
  ['mxgraph.arrows2.twoWayArrow', 'block-arrow-both'],
  ['mxgraph.flowchart.database', 'database'],
  ['mxgraph.flowchart.document', 'document'],
  ['mxgraph.flowchart.document2', 'document'],
  ['mxgraph.flowchart.data', 'parallelogram'],
  ['mxgraph.flowchart.decision', 'diamond'],
  ['mxgraph.flowchart.delay', 'delay'],
  ['mxgraph.flowchart.display', 'display'],
  ['mxgraph.flowchart.extract_or_measurement', 'triangle'],
  ['mxgraph.flowchart.internal_storage', 'internal-storage'],
  ['mxgraph.flowchart.manual_input', 'manual-input'],
  ['mxgraph.flowchart.manual_operation', 'manual-operation'],
  ['mxgraph.flowchart.off-page_reference', 'offpage'],
  ['mxgraph.flowchart.on-page_reference', 'ellipse'],
  ['mxgraph.flowchart.predefined_process', 'predefined-process'],
  ['mxgraph.flowchart.preparation', 'hexagon'],
  ['mxgraph.flowchart.process', 'rectangle'],
  ['mxgraph.flowchart.terminator', 'rounded-rectangle'],
]);

// A direction rotates the stencil clockwise from its own default orientation.
const directions = ['east', 'south', 'west', 'north'];
const arrows: ShapeKind[][] = [
  [
    'block-arrow-right',
    'block-arrow-down',
    'block-arrow-left',
    'block-arrow-up',
  ],
  ['block-arrow-both', 'block-arrow-vertical'],
];

type ShapeStyle = Pick<DrawioStyle, 'get' | 'flag' | 'losses'>;

function swimlane(style: ShapeStyle): ShapeKind {
  // mxGraph's horizontal flag describes the heading, Studio's the flow.
  // Studio computes its own divider and uses a single fill for both regions.
  const horizontal = style.get('horizontal') ?? '1';
  const direction = style.get('direction') ?? 'east';
  const ambiguous = ['shape', 'startSize'].some((key) => style.losses.has(key));
  const size = style.get('startSize');
  const layout = style.get('childLayout');
  if (size !== undefined) style.losses.add('startSize');
  if (direction !== 'east') style.losses.add('direction');
  if (layout !== undefined) style.losses.add('childLayout');
  if (horizontal !== '0' && horizontal !== '1') style.losses.add('horizontal');
  // Keep the existing container fallback for headerless frames and
  // layout-managed stacks such as UML classes.
  if (
    ambiguous ||
    style.losses.has('horizontal') ||
    style.losses.has('direction') ||
    layout !== undefined ||
    (size !== undefined &&
      (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(size) ||
        !Number.isFinite(Number(size)) ||
        Number(size) <= 0))
  )
    return 'container';
  return horizontal === '0' ? 'swimlane-horizontal' : 'swimlane-vertical';
}

export function drawioShape(style: ShapeStyle): ShapeKind {
  const raw = style.get('shape') ?? 'rectangle';
  let kind = raw === 'swimlane' ? swimlane(style) : kinds.get(raw);
  // The default triangle points east in draw.io and north in Studio.
  if (raw === 'triangle' && style.get('direction') !== 'north')
    style.losses.add('direction');
  if (kind) {
    for (const variants of arrows) {
      const base = variants.indexOf(kind);
      if (base === -1) continue;
      const turns = directions.indexOf(style.get('direction') ?? 'east');
      if (turns === -1) {
        style.losses.add('direction');
        kind = undefined;
      } else {
        kind = variants[(base + turns) % variants.length];
      }
      break;
    }
  }
  if (raw === 'mxgraph.arrows2.arrow') {
    const notch = style.get('notch');
    if (notch !== undefined && notch !== '0') style.losses.add('notch');
  }
  if (
    !kind ||
    ['doubleEllipse', 'swimlane', 'group', 'cylinder3'].includes(raw)
  )
    style.losses.add('shape');
  if (style.flag('rounded')) {
    if (kind === 'rectangle') kind = 'rounded-rectangle';
    else style.losses.add('rounded');
  }
  return kind ?? 'rectangle';
}
