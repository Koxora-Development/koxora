import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  validateProject,
  type Json,
  type Project,
} from '@koxora/project';
import { applyConnectionCode, connectionCode } from './page-code-connections';
import { applyEdit } from './editing';
import { readConnection } from './connections';
import { CONNECTION_KEY, jsonObject } from './shapes';
import { readRichText } from './rich-text';

const id = () => crypto.randomUUID();
const now = '2026-12-21T08:30:00.000Z';
const page = (p: Project) => p.documents[0].pages[0];
function fixture() {
  let project = createProject('Network', id, now);
  for (const x of [-200, 200])
    project = applyEdit(
      project,
      project.documents[0].id,
      page(project).id,
      {
        type: 'insert',
        kind: 'rectangle',
        id: id(),
        layerId: page(project).layers[0].id,
        position: { x, y: 0 },
        geometry: { x, y: 0, width: 360, height: 100, rotation: 0 },
        snap: false,
      },
      now,
    );
  return project;
}
function apply(p: Project, rows: unknown[]) {
  return applyConnectionCode(p, p.documents[0].id, page(p).id, rows, now);
}
function row(p: Project) {
  const [a, b] = page(p).nodes;
  return {
    id: id(),
    layer: a.layerId,
    from: { shape: a.id, anchor: { x: 0.25, y: 0 } },
    to: { shape: b.id },
    label: 'LAN',
  };
}
const first = (p: Project) =>
  connectionCode(page(p))[0] as Record<string, Json>;

describe('live page connections', () => {
  it('creates native connectors with geometry-aware ports and keeps the selected port after resizing', async () => {
    const project = fixture(),
      item = row(project);
    let next = apply(project, [item]);
    const edge = page(next).connections[0];
    const [a, b] = page(next).nodes;
    expect(edge).toMatchObject({ id: item.id, sourceId: a.id, targetId: b.id });
    expect(readConnection(edge).sourceAnchor).toEqual({ x: 0.25, y: 0 });
    expect(page(project).connections).toHaveLength(0);
    next = applyEdit(
      next,
      next.documents[0].id,
      page(next).id,
      {
        type: 'transform',
        geometries: { [a.id]: { ...a.geometry, width: 120 } },
      },
      now,
    );
    const changed = apply(next, [
      {
        ...first(next),
        label: 'VLAN 1',
        lineStyle: 'dashed',
        targetMarker: 'triangle',
        style: { stroke: '#7D3388' },
      },
    ]);
    const reopened = await importProject(await exportProject(changed));
    expect(first(reopened)).toMatchObject({
      id: item.id,
      from: item.from,
      label: 'VLAN 1',
      lineStyle: 'dashed',
      targetMarker: 'triangle',
      style: { stroke: '#7D3388' },
    });
    expect(apply(reopened, connectionCode(page(reopened)))).toBe(reopened);
  });

  it('distinguishes floating points, attached ports and explicitly edited bend handles', () => {
    const p = fixture();
    const points = [
      { x: 3, y: 7 },
      { x: 100, y: 19 },
    ];
    const connected = apply(p, [
      {
        ...row(p),
        to: { x: 500, y: -40 },
        routing: 'curved',
        waypoints: points,
      },
    ]);
    expect(readConnection(page(connected).connections[0]).cubicControls).toBe(
      true,
    );
    const item = first(connected);
    expect(item.to).toEqual({ x: 500, y: -40 });
    expect(() => apply(connected, [{ ...item, routing: 'straight' }])).toThrow(
      'connections[0].routing',
    );
    const changed = apply(connected, [
      {
        ...item,
        to: { shape: page(p).nodes[1].id, anchor: 'north' },
        waypoints: [],
      },
    ]);
    expect(page(changed).connections[0].targetPoint).toBeUndefined();
    expect(page(changed).connections[0].waypoints).toEqual([]);
    expect(first(changed).to).toEqual({
      shape: page(p).nodes[1].id,
      anchor: 'north',
    });
  });

  it('keeps mixed rich labels and imported properties through unrelated edits', () => {
    const p = fixture();
    const richText = {
      version: 1,
      paragraphs: [
        {
          align: 'center',
          runs: [
            { text: 'A', style: {} },
            { text: 'B', style: { fontWeight: 700 } },
          ],
        },
      ],
    };
    const linked = apply(p, [{ ...row(p), label: 'AB' }]);
    const { label: unused, ...rest } = first(linked);
    expect(unused).toBe('AB');
    const next = apply(linked, [{ ...rest, richText }]);
    const ext = jsonObject(
      page(next).connections[0].extensions[CONNECTION_KEY],
    );
    ext.future = { preserve: true };
    const item = first(next);
    expect(item.richText).toEqual(richText);
    expect(item).not.toHaveProperty('label');
    expect(() => apply(next, [{ ...item, label: 'flat' }])).toThrow(
      'connections[0].richText',
    );
    const style = { strokeWidth: 6, fontWeight: 700 };
    const changed = apply(next, [{ ...item, style }]);
    const edge = page(changed).connections[0];
    expect(readRichText(edge)).toEqual(richText);
    expect(edge.extensions[CONNECTION_KEY]).toMatchObject({
      future: { preserve: true },
      style,
    });
    const created = apply(p, [{ ...rest, richText, style }]);
    expect(readRichText(page(created).connections[0])).toEqual(richText);
  });

  it('protects hidden imported paint values while allowing edits to other style keys', () => {
    const p = fixture();
    const linked = apply(p, [row(p)]);
    const ext = jsonObject(
      page(linked).connections[0].extensions[CONNECTION_KEY],
    );
    const hidden = {
      stroke: { vendor: 'gradient' },
      opacity: 4,
      fontSize: null,
    };
    ext.style = { ...hidden, strokeWidth: 3 };
    validateProject(linked);
    const item = first(linked);
    expect(item.style).toEqual({ strokeWidth: 3 });
    const style = { strokeWidth: 5, textColor: '#112233' };
    for (const [key, value] of Object.entries({
      stroke: '#112233',
      opacity: 0.6,
      fontSize: 14,
    }))
      expect(() =>
        apply(linked, [{ ...item, style: { ...style, [key]: value } }]),
      ).toThrow('connections[0].style.' + key);
    const edited = apply(linked, [{ ...item, label: 'Updated', style }]);
    expect(first(edited).style).toEqual(style);
    expect(
      page(edited).connections[0].extensions[CONNECTION_KEY],
    ).toMatchObject({
      label: 'Updated',
      style: { ...hidden, ...style },
    });
    expect(ext.style).toEqual({ ...hidden, strokeWidth: 3 });
  });

  it('rejects invalid endpoints, unsupported fields, duplicate IDs and invalid style data without a partial edit', () => {
    const p = fixture(),
      item = row(p);
    for (const patch of [
      { from: { shape: item.from.shape, anchor: { x: 0.22, y: 0 } } },
      { from: { shape: item.from.shape, anchor: { x: 0.25, y: 0, z: 1 } } },
      { to: { shape: id() } },
      { to: { shape: item.from.shape } },
      { to: { x: 0, y: 0, shape: item.to.shape } },
      { from: null },
      { to: { x: 0, y: Infinity } },
      { to: { x: 1e11, y: 56 } },
      { type: 'line' },
      { label: 1 },
      { routing: 'ellipse' },
      { id: item.from.shape },
      { style: { fill: '#aaaacc' } },
      { style: { stroke: 'url(file)' } },
      { waypoints: [{ x: 0, y: 0 }] },
      { arrow: 'true' },
      { lineStyle: 'double' },
    ])
      expect(() => apply(p, [{ ...item, ...patch }])).toThrow('connections[0]');
    expect(() => apply(p, [item, { ...item, label: 'Other' }])).toThrow(
      'connections[1]',
    );
    expect(page(p).connections).toHaveLength(0);
  });

  it('keeps protected edges readable and disallows removing, replacing or editing them', () => {
    const p = fixture(),
      item = row(p);
    const linked = apply(p, [item]);
    expect(() => apply(linked, [])).toThrow('connections');
    expect(() => apply(linked, [{ ...item, id: id() }])).toThrow(
      'connections[0].id',
    );
    for (const mode of ['locked', 'hidden', 'future']) {
      const copy = structuredClone(linked);
      const current = page(copy);
      if (mode === 'locked') current.layers[0].locked = true;
      if (mode === 'hidden') current.layers[0].visible = false;
      if (mode === 'future')
        current.connections[0].extensions[CONNECTION_KEY] = {
          version: 2,
          keep: true,
        };
      validateProject(copy);
      const original = first(copy);
      expect(apply(copy, [original])).toBe(copy);
      expect(() => apply(copy, [{ ...original, label: 'Changed' }])).toThrow(
        'connections[0]',
      );
    }
  });

  it('requires explicit changes to decorated routes and preserves unknown data on saved anchors', () => {
    const p = fixture();
    const decorated = {
      ...row(p),
      arrow: false,
      sourceMarker: 'circle',
      routing: 'orthogonal',
      style: { strokeWidth: 4 },
    };
    const next = apply(p, [decorated]);
    expect(apply(next, [decorated])).toBe(next);
    for (const key of ['arrow', 'sourceMarker', 'routing', 'label', 'style']) {
      const copy = first(next);
      delete copy[key];
      expect(() => apply(next, [copy])).toThrow('connections[0].' + key);
    }
    const ext = jsonObject(
      page(next).connections[0].extensions[CONNECTION_KEY],
    );
    jsonObject(ext.sourceAnchor).custom = 1;
    validateProject(next);
    const code = first(next);
    const edited = apply(next, [{ ...code, label: 'New label' }]);
    expect(first(edited).from).toMatchObject({ anchor: { custom: 1 } });
    expect(() => apply(next, [{ ...code, from: decorated.from }])).toThrow(
      'connections[0].from.anchor',
    );
  });

  it('bounds changed rows without limiting larger existing pages', () => {
    const p = fixture();
    const rows = Array.from({ length: 65 }, (_, i) => ({
      ...row(p),
      label: 'Port ' + i,
    }));
    expect(() => apply(p, rows)).toThrow('connections[64]');
    const large = apply(apply(p, rows.slice(0, 64)), [...rows]);
    const code = connectionCode(page(large));
    expect(code).toHaveLength(65);
    expect(apply(large, code)).toBe(large);
  });
});
