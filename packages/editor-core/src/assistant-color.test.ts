import { describe, expect, it } from 'vitest';
import { exportProject, importProject, type Project } from '@koxora/project';
import {
  assistantPlans,
  assistantScope,
  buildScene,
  compileDiagram,
  parseActionProposal,
  StudioHistory,
} from './index';

const uuid = () => crypto.randomUUID();
const now = '2026-06-05T00:00:00.000Z';
const project = () =>
  compileDiagram(
    { format: 'mmd', text: 'flowchart LR\nA[Gateway] -->|LAN| B[Switch]' },
    true,
    'Office',
    uuid,
    now,
  );
const page = (p: Project) => p.documents[0].pages[0];
const select = (p: Project) => ({ project: p, pages: [page(p).id] });
const node = {
  op: 'color',
  page: 'p1',
  id: 'n1',
  fill: '#a0B1c2',
  stroke: '#213142',
};
const line = { op: 'color', page: 'p1', id: 'c1', stroke: '#117733' };

describe('assistant color actions', () => {
  it('updates existing shapes and connections together without changing identity, geometry or routing', async () => {
    const original = project();
    const source = page(original);
    const scene = buildScene(source);
    const scope = assistantScope([select(original)], original);
    const [snapshot] = JSON.parse(scope.payload).pages;
    expect(snapshot.shapes[0]).toMatchObject({
      id: 'n1',
      fill: scene.nodes[0].style.fill,
      stroke: scene.nodes[0].style.stroke,
    });
    expect(snapshot.connections).toMatchObject([
      {
        id: 'c1',
        editable: true,
        from: 'n1',
        to: 'n2',
        stroke: scene.connections[0].style.stroke,
      },
    ]);
    expect(scope.payload).not.toMatch(/[a-f0-9]{8}-/);
    const [plan] = assistantPlans(scope, [node, line], uuid, now);
    expect(plan.changes.map((item) => item.summary)).toEqual([
      'Gateway → #a0B1c2 / #213142',
      'LAN → #117733',
    ]);
    expect(JSON.parse(plan.changes[1].details)).toMatchObject({
      ...line,
      before: [
        { id: 'c1', text: 'LAN', stroke: snapshot.connections[0].stroke },
      ],
    });
    const history = new StudioHistory();
    const updated = history.workspace(plan);
    const saved = page(await importProject(await exportProject(updated)));
    const next = buildScene(saved);
    expect(next.nodes[0].style).toMatchObject({
      fill: node.fill,
      stroke: node.stroke,
    });
    expect(next.connections[0].style.stroke).toBe(line.stroke);
    expect(saved.nodes.map((n) => n.geometry)).toEqual(
      source.nodes.map((n) => n.geometry),
    );
    const { id, sourceId, targetId, waypoints } = source.connections[0];
    expect(saved.connections[0]).toMatchObject({
      id,
      sourceId,
      targetId,
      waypoints,
    });
    expect(
      history.travel(updated, '', source.id, 'undo', now).documents,
    ).toEqual(original.documents);
  });

  it('supports XML, including previously inserted shapes in the same response', () => {
    const scope = assistantScope([select(project())]);
    const reply = [
      '<tool_call><function=shape><parameter=page>p1</parameter><parameter=id>s1</parameter><parameter=kind>rectangle</parameter><parameter=x>20</parameter><parameter=y>300</parameter><parameter=text>NAS</parameter></function></tool_call>',
      '<tool_call><function=color><parameter=page>p1</parameter><parameter=id>s1</parameter><parameter=fill>#223344</parameter><parameter=stroke>#112233</parameter></function></tool_call>',
      '<tool_call><function=tool><parameter=action>color</parameter><parameter=page>p1</parameter><parameter=id>c1</parameter><parameter=stroke>#ff7500</parameter></function></tool_call>',
    ].join('\n');
    const proposal = parseActionProposal(reply, scope)!;
    expect(proposal.standalone).toBe(true);
    const [plan] = assistantPlans(scope, proposal.actions, uuid, now);
    const scene = buildScene(page(plan.after));
    expect(scene.nodes.find((n) => n.label === 'NAS')?.style).toMatchObject({
      fill: '#223344',
      stroke: '#112233',
    });
    expect(scene.connections[0].style.stroke).toBe('#ff7500');
    expect(() =>
      parseActionProposal(reply.replace('id>c1', 'id>n1'), scope),
    ).toThrow();
  });

  it('resolves c1 independently on each page and never treats it as a node', () => {
    const first = project(),
      second = project();
    const scope = assistantScope([select(first), select(second)]);
    const [plan] = assistantPlans(scope, [{ ...line, page: 'p2' }], uuid, now);
    expect(plan.before).toBe(second);
    expect(buildScene(page(plan.after)).connections[0].style.stroke).toBe(
      line.stroke,
    );
    expect(buildScene(page(first)).connections[0].style.stroke).not.toBe(
      line.stroke,
    );
    const remove = { op: 'deleteShape', page: 'p1', id: 'c1' };
    expect(() => assistantPlans(scope, [remove], uuid, now, true)).toThrow();
    expect(() =>
      assistantPlans(scope, [{ ...remove, id: 'n1' }, line], uuid, now, true),
    ).toThrow();
  });

  it.each(['connection', 'endpoint'])(
    'respects hidden and locked %s layers',
    (kind) => {
      const original = project();
      const source = page(original);
      const layer = { ...source.layers[0], id: uuid() };
      source.layers.push(layer);
      const protectedItem =
        kind === 'connection' ? source.connections[0] : source.nodes[1];
      protectedItem.layerId = layer.id;
      for (const hidden of [true, false]) {
        layer.visible = !hidden;
        layer.locked = !hidden;
        const scope = assistantScope([select(original)]);
        const [snapshot] = JSON.parse(scope.payload).pages;
        if (hidden) expect(snapshot.connections).toEqual([]);
        else expect(snapshot.connections[0].editable).toBe(false);
        expect(() => assistantPlans(scope, [line], uuid, now)).toThrow();
        if (kind === 'endpoint')
          expect(() =>
            assistantPlans(scope, [{ ...node, id: 'n2' }], uuid, now),
          ).toThrow();
      }
    },
  );

  it('rejects unknown, omitted and out-of-scope targets, and invalid colors atomically', () => {
    const first = project(),
      other = project();
    const snapshot = structuredClone(first);
    const scope = assistantScope(
      [select(first), select(other)],
      first,
      new Set(),
    );
    for (const action of [
      { ...line, id: 'c2' },
      { ...line, id: page(first).connections[0].id },
      { ...line, page: 'p2' },
      { ...line, page: 'p3' },
      { ...line, fill: '#ffff00' },
      { ...line, stroke: '#123' },
      { ...line, stroke: 'none' },
      { ...line, stroke: 'url(https://example.invalid)' },
      { ...node, stroke: '#abcdefgh' },
      { ...node, stroke: null },
      { ...node, id: 'c1' },
      { ...line, id: 'n1' },
      { op: 'label', page: 'p1', id: 'c1', text: 'Test' },
    ])
      expect(() => assistantPlans(scope, [node, action], uuid, now)).toThrow();
    expect(first).toEqual(snapshot);
  });
});
