import { describe, expect, it } from 'vitest';
import { DrawioStyle } from './drawio-style';

function readShape(raw: string) {
  const style = new DrawioStyle(raw);
  return { kind: style.shape(), losses: style.finish().sort() };
}

describe('draw.io vertex shapes', () => {
  it.each([
    ['manualInput', 'manual-input'],
    ['internalStorage', 'internal-storage'],
    ['offPageConnector', 'offpage'],
    ['process', 'predefined-process'],
    ['mxgraph.flowchart.process', 'rectangle'],
    ['mxgraph.flowchart.predefined_process', 'predefined-process'],
    ['mxgraph.flowchart.preparation', 'hexagon'],
    ['mxgraph.flowchart.manual_input', 'manual-input'],
    ['mxgraph.flowchart.manual_operation', 'manual-operation'],
    ['mxgraph.flowchart.internal_storage', 'internal-storage'],
    ['mxgraph.flowchart.delay', 'delay'],
    ['mxgraph.flowchart.display', 'display'],
    ['mxgraph.flowchart.document2', 'document'],
    ['mxgraph.flowchart.extract_or_measurement', 'triangle'],
    ['mxgraph.flowchart.on-page_reference', 'ellipse'],
    ['mxgraph.flowchart.off-page_reference', 'offpage'],
    ['umlActor', 'uml-actor'],
    ['endState', 'uml-final'],
    ['note2', 'note'],
  ])('maps %s to the corresponding native symbol', (name, kind) => {
    expect(readShape(`shape=${name};`)).toEqual({ kind, losses: [] });
  });

  it.each([
    ['east', 'block-arrow-right', 'block-arrow-both'],
    ['west', 'block-arrow-left', 'block-arrow-both'],
    ['north', 'block-arrow-up', 'block-arrow-vertical'],
    ['south', 'block-arrow-down', 'block-arrow-vertical'],
  ])(
    'preserves %s for single and double block arrows',
    (direction, single, double) => {
      for (const shape of ['arrow', 'mxgraph.arrows2.arrow;notch=0']) {
        expect(readShape(`shape=${shape};direction=${direction};`)).toEqual({
          kind: single,
          losses: [],
        });
      }
      expect(
        readShape(`shape=mxgraph.arrows2.twoWayArrow;direction=${direction};`),
      ).toEqual({
        kind: double,
        losses: [],
      });
    },
  );

  it.each([
    ['arrow_right', 'block-arrow-right', 'block-arrow-down'],
    ['arrow_down', 'block-arrow-down', 'block-arrow-left'],
    ['arrow_left', 'block-arrow-left', 'block-arrow-up'],
    ['arrow_up', 'block-arrow-up', 'block-arrow-right'],
    ['two_way_arrow_horizontal', 'block-arrow-both', 'block-arrow-vertical'],
    ['two_way_arrow_vertical', 'block-arrow-vertical', 'block-arrow-both'],
  ])('rotates %s relative to its stencil', (name, original, rotated) => {
    const shape = `shape=mxgraph.arrows.${name};`;
    expect(readShape(shape)).toEqual({ kind: original, losses: [] });
    expect(readShape(shape + 'direction=south;')).toEqual({
      kind: rotated,
      losses: [],
    });
  });

  it('leaves reflection and rotation to node geometry and reports custom proportions', () => {
    const style = new DrawioStyle(
      'shape=mxgraph.arrows2.arrow;dy=0.6;dx=40;flipH=1;rotation=20;notch=15;',
    );
    expect(style.flag('flipH')).toBe(true);
    expect(style.get('rotation')).toBe('20');
    expect(style.shape()).toBe('block-arrow-right');
    expect(style.finish().sort()).toEqual(['dx', 'dy', 'notch']);
  });

  it.each(['arrow', 'mxgraph.arrows2.twoWayArrow'])(
    'does not guess a direction for %s',
    (shape) => {
      expect(readShape(`shape=${shape};direction=northeast;`)).toEqual({
        kind: 'rectangle',
        losses: ['direction', 'shape'],
      });
    },
  );

  it('does not silently consume unrelated direction or rounding settings', () => {
    expect(readShape('manualInput;direction=south;rounded=1;')).toEqual({
      kind: 'manual-input',
      losses: ['direction', 'rounded'],
    });
    expect(readShape('rounded=1;')).toEqual({
      kind: 'rounded-rectangle',
      losses: [],
    });
  });

  it('distinguishes the default triangle from a north-facing triangle', () => {
    expect(readShape('triangle;')).toEqual({
      kind: 'triangle',
      losses: ['direction'],
    });
    expect(readShape('triangle;direction=north;')).toEqual({
      kind: 'triangle',
      losses: [],
    });
  });

  it.each([
    ['doubleEllipse', 'ellipse'],
    ['group', 'rectangle'],
    ['cylinder3', 'database'],
    ['actor', 'rectangle'],
    ['umlLifeline', 'rectangle'],
    ['mxgraph.flowchart.multi-document', 'rectangle'],
    ['__proto__', 'rectangle'],
  ])('reports simplified or unsupported %s', (name, kind) => {
    expect(readShape(`shape=${name};`)).toEqual({ kind, losses: ['shape'] });
  });

  it.each([
    ['swimlane;', 'swimlane-vertical'],
    ['shape=swimlane;horizontal=1;', 'swimlane-vertical'],
    ['swimlane;horizontal=0;direction=east;', 'swimlane-horizontal'],
  ])(
    'uses the heading side to map %s and reports visual differences',
    (raw, kind) => {
      expect(readShape(raw)).toEqual({ kind, losses: ['shape'] });
      expect(readShape(raw + 'startSize=42.5;swimlaneFillColor=#abc;')).toEqual(
        {
          kind,
          losses: ['shape', 'startSize', 'swimlaneFillColor'],
        },
      );
    },
  );

  it.each([
    'startSize=0',
    'startSize=-8',
    'startSize=NaN',
    'startSize=0;startSize=20',
    'childLayout=stackLayout',
    'direction=south',
    'horizontal=2',
    'horizontal=0;horizontal=1',
    'shape=swimlane',
  ])('keeps an ambiguous or unsupported lane as a container for %s', (raw) => {
    const result = readShape(`swimlane;${raw};`);
    expect(result.kind).toBe('container');
    expect(result.losses).toContain(raw.split('=')[0]);
  });
});
