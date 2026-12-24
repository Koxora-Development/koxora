import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  type Project,
} from '@koxora/project';
import {
  assistantPlans,
  assistantProject,
  assistantScope,
  buildScene,
  pageCode,
  parseActionProposal,
  reviewProjectColors,
  resolveAppearance,
} from './index';
import { clippedSegment } from './interaction';
import { intersects } from './viewport';

const uuid = () => crypto.randomUUID();
const now = '2026-12-24T11:00:00.000Z';
const shape = (id: string, kind: string, x = 0, y = 0) => ({
  id,
  kind,
  text: id,
  x,
  y,
  width: 100,
  height: 80,
  layer: 'base',
});
const link = (a: string, b: string) => ({
  id: a + 'To' + b,
  layer: 'base',
  from: { shape: a },
  to: { shape: b },
  arrow: false,
});
const gateway = shape('Gateway', 'isometric-router');
const hub = shape('Switch', 'isometric-switch', 0, 200);
const network = {
  title: 'Network',
  format: 'json',
  layers: [{ id: 'base', title: 'Devices' }],
  shapes: [gateway, hub],
  connections: [link('Gateway', 'Switch')],
};
const proposal = (diagram: object) => ({
  op: 'createProject',
  title: 'Office',
  documents: [{ title: 'Building', pages: [diagram] }],
});
const generate = (diagram: object) =>
  assistantProject(proposal(diagram), uuid, now);
const sheet = (p: Project) => p.documents[0].pages[0];
function scopeFor(p: Project) {
  return assistantScope([{ project: p, pages: [sheet(p).id] }], p);
}
function clear(project: Project) {
  const scene = buildScene(sheet(project));
  for (const [i, node] of scene.nodes.entries()) {
    const box = node.externalLabelBox!;
    expect(box.y).toBeGreaterThan(node.bounds.y + node.bounds.height);
    for (const other of scene.nodes.slice(i + 1))
      expect(intersects(node.visualBounds!, other.visualBounds!)).toBe(false);
    for (const edge of scene.connections)
      expect(clippedSegment(edge.points[0], edge.points[1], box)).toBeNull();
  }
}

describe('assistant device layout', () => {
  it('moves a vertical link out of its own caption and preserves both endpoints', async () => {
    const project = generate(network);
    clear(project);
    const page = sheet(project);
    expect(page.nodes[0].geometry.x).toBeLessThan(page.nodes[1].geometry.x);
    expect(page.connections[0]).toMatchObject({
      sourceId: page.nodes[0].id,
      targetId: page.nodes[1].id,
    });
    expect(sheet(await importProject(await exportProject(project)))).toEqual(
      page,
    );
    expect(pageCode(page).readOnly).toBe(false);
  });

  it('keeps clear custom coordinates, styling and unrelated content intact', () => {
    const input = {
      ...network,
      shapes: [
        {
          ...gateway,
          style: {
            labelPosition: 'above',
            fill: '#456789',
            deviceStyle: 'outline',
          },
        },
        { ...hub, x: 240, y: 24 },
      ],
    };
    const original = structuredClone(input);
    const page = sheet(generate(input));
    expect(input).toEqual(original);
    expect(page.nodes[1].geometry).toMatchObject({ x: 240, y: 24 });
    expect(resolveAppearance(page.nodes[0])).toMatchObject({
      labelPosition: 'below',
      fill: '#456789',
      deviceStyle: 'outline',
    });
    const framed = sheet(
      generate({
        ...network,
        shapes: [...network.shapes, shape('Title', 'text')],
      }),
    );
    expect(framed.nodes[1].geometry).toMatchObject({ x: 0, y: 200 });
    expect(resolveAppearance(framed.nodes[2]).labelPosition).toBe('center');
  });

  it('spreads a dense star without clipping names or relying on link direction', () => {
    const clients = Array.from({ length: 12 }, (_, i) =>
      shape('PC' + i, 'isometric-monitor'),
    );
    const shapes = [{ ...hub, text: 'Core-Switch' }, ...clients];
    const make = (reverse: boolean) =>
      generate({
        ...network,
        shapes,
        connections: clients.map(({ id }) =>
          reverse ? link(id, 'Switch') : link('Switch', id),
        ),
      });
    const a = make(false),
      b = make(true);
    clear(a);
    clear(b);
    expect(sheet(a).nodes.map((n) => n.geometry)).toEqual(
      sheet(b).nodes.map((n) => n.geometry),
    );
    expect(sheet(a).connections).toHaveLength(12);
  });

  it('reserves multiple lines for wide device names on each independent segment', () => {
    const text = 'WWW-WLAN-Öffentlicher-Bereich-接入点';
    const detail = {
      ...network,
      shapes: [
        { ...gateway, text, rotation: 90, width: 180 },
        hub,
        shape('Other', 'router'),
        shape('PC', 'laptop'),
      ],
      connections: [...network.connections, link('Other', 'PC')],
    };
    const saved = generate(detail);
    clear(saved);
    const [device] = buildScene(sheet(saved)).nodes;
    expect(device.label).toBe(text);
    expect(device.externalLabelBox!.height).toBeGreaterThan(40);
    expect(JSON.parse(pageCode(sheet(saved)).text).shapes[0].text).toBe(text);
  });

  it('lays out a shape batch only on an initially empty page', () => {
    const empty = createProject('Office', uuid, now);
    const actions = [gateway, hub].map((n, i) => ({
      op: 'shape',
      page: 'p1',
      kind: n.kind,
      id: 's' + (i + 1),
      text: n.text,
      x: 200,
      y: 200,
    }));
    const add = {
      op: 'connect',
      page: 'p1',
      from: 's1',
      to: 's2',
      label: 'LAN',
    };
    const [plan] = assistantPlans(
      scopeFor(empty),
      [...actions, add],
      uuid,
      now,
    );
    clear(plan.after);
    expect(sheet(empty).nodes).toHaveLength(0);
    const [more] = assistantPlans(
      scopeFor(plan.after),
      [actions[0]],
      uuid,
      now,
    );
    expect(sheet(more.after).nodes.slice(0, 2)).toEqual(
      sheet(plan.after).nodes,
    );
    expect(resolveAppearance(sheet(more.after).nodes[2]).labelPosition).toBe(
      'below',
    );
  });

  it('compiles diagram actions with the exact positions shown in the review', () => {
    const empty = createProject('Office', uuid, now);
    const [plan] = assistantPlans(
      scopeFor(empty),
      [{ ...network, op: 'diagram', page: 'p1' }],
      uuid,
      now,
    );
    const page = plan.after.documents[0].pages[1];
    const shown = JSON.parse(plan.changes[0].details);
    for (const [i, n] of page.nodes.entries()) {
      expect(shown.shapes[i]).toMatchObject({
        id: network.shapes[i].id,
        x: n.geometry.x,
        y: n.geometry.y,
        style: { labelPosition: 'below' },
      });
    }
  });
});

describe('reviewing a repeated project as a palette', () => {
  const existing = generate(network);
  const scope = scopeFor(existing);
  const paint = {
    ...network,
    shapes: [{ ...gateway, style: { stroke: '#234567' } }, hub],
    connections: [{ ...network.connections[0], style: { stroke: '#6789ab' } }],
  };
  const raw = JSON.stringify({ actions: [proposal(paint)] });
  it('offers only explicit colors on the shared original, always for review after repair', () => {
    const parsed = parseActionProposal(raw + ']}', scope)!;
    expect(parsed).toMatchObject({ standalone: false, colorsOnly: true });
    const copy = assistantProject(parsed.actions[0], uuid, now);
    const colors = reviewProjectColors(scope, copy, parsed.actions[0])!;
    expect(colors).toEqual([
      {
        op: 'color',
        page: 'p1',
        id: 'n1',
        fill: resolveAppearance(sheet(existing).nodes[0]).fill,
        stroke: '#234567',
      },
      { op: 'color', page: 'p1', id: 'c1', stroke: '#6789ab' },
    ]);
    const [plan] = assistantPlans(scope, colors, uuid, now);
    expect(sheet(plan.after).nodes.map((n) => n.id)).toEqual(
      sheet(existing).nodes.map((n) => n.id),
    );
    expect(
      reviewProjectColors(scopeFor(plan.after), copy, parsed.actions[0]),
    ).toEqual([]);
  });
  it('does not retarget altered topology, unshared pages, or ambiguous repairs', () => {
    const changed = { ...paint, connections: [link('Switch', 'Gateway')] };
    expect(
      reviewProjectColors(scope, generate(changed), proposal(changed)),
    ).toBeNull();
    expect(
      reviewProjectColors(
        assistantScope([{ project: existing, pages: [sheet(existing).id] }]),
        generate(paint),
        proposal(paint),
      ),
    ).toBeNull();
    expect(() => parseActionProposal(raw + ']}')).toThrow();
    for (const value of [
      raw + ']}]}',
      raw.slice(0, -1),
      raw + ']} extra',
      raw.replace('Office', 'Elsewhere') + ']}',
    ])
      expect(() => parseActionProposal(value, scope)).toThrow();
  });
});
