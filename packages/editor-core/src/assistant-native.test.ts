import { describe, expect, it } from 'vitest';
import { createProject, exportProject, importProject } from '@koxora/project';
import {
  activePageId,
  applyWorkbook,
  assistantPlans,
  assistantProject,
  assistantScope,
  diagramSource,
  pageCode,
  parseActionProposal,
  readPageTool,
  readConnection,
  readTextRegions,
  resolveAppearance,
  StudioHistory,
} from './index';

const uuid = () => crypto.randomUUID();
const now = '2026-06-05T00:00:00.000Z';
const layer = { id: 'base', title: 'Content' };
const shape = {
  id: 'a',
  layer: 'base',
  kind: 'rectangle',
  x: 0,
  y: 0,
  width: 160,
  height: 80,
  text: 'Plan',
  style: { fill: '#cfe4ff' },
};
const next = { ...shape, id: 'b', x: 300, text: 'Build' };
const edge = {
  id: 'link',
  layer: 'base',
  from: { shape: 'a' },
  to: { shape: 'b' },
  label: 'Next',
  arrow: true,
};
const page = {
  title: 'Workflow',
  format: 'json',
  layers: [layer],
  shapes: [shape, next],
  connections: [edge],
};
const workbook = (...pages: unknown[]) => ({
  op: 'createProject',
  title: 'Delivery',
  documents: [{ title: 'Build', pages }],
});

describe('native assistant pages', () => {
  it('creates portable, editable JSON pages with fresh identities and no scratch content', async () => {
    const raw = JSON.stringify({
      actions: [
        workbook(page, page, {
          title: 'Goals',
          format: 'md',
          text: '# Deliver',
        }),
      ],
    });
    const proposal = parseActionProposal(raw)!;
    const project = assistantProject(proposal.actions[0], uuid, now);
    const saved = await importProject(await exportProject(project));
    const [first, second, third] = saved.documents[0].pages;
    expect(saved.documents[0].pages).toHaveLength(3);
    expect(first.title).toBe('Workflow');
    expect(diagramSource(first)).toBeNull();
    expect(diagramSource(third)).toEqual({ format: 'md', text: '# Deliver' });
    expect(first.layers).toMatchObject([
      { title: 'Content', visible: true, locked: false },
    ]);
    expect(first.nodes[0].geometry).toMatchObject({
      x: 0,
      y: 0,
      width: 160,
      height: 80,
    });
    expect(resolveAppearance(first.nodes[0]).fill).toBe('#cfe4ff');
    expect(readConnection(first.connections[0])).toMatchObject({
      label: 'Next',
      arrow: true,
    });
    expect(first.connections[0].sourceId).toBe(first.nodes[0].id);
    expect(second.connections[0].targetId).toBe(second.nodes[1].id);
    const ids = [first, second].flatMap((p) =>
      [p, ...p.layers, ...p.nodes, ...p.connections].map((item) => item.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('a');
    expect(pageCode(first).readOnly).toBe(false);
    expect(JSON.parse(pageCode(first).text).shapes).toMatchObject([
      { text: 'Plan' },
      { text: 'Build' },
    ]);
    expect(first.viewport.x).toBeGreaterThan(0);
    expect(saved.assets).toEqual([]);
    expect(saved.datasets).toEqual([]);
  });
  it('appends a native network to the authorized document as a single undoable change', async () => {
    const base = applyWorkbook(
      createProject('Original', uuid, now),
      { type: 'newDocument', title: 'Network' },
      uuid,
      now,
    );
    const target = base.documents[1].pages[0];
    const access = assistantScope([{ project: base, pages: [target.id] }]);
    const network = {
      ...page,
      op: 'diagram',
      page: 'p1',
      title: 'Home network',
      layers: [layer, { id: 'wires', title: 'Links', parent: layer.id }],
      shapes: [
        {
          ...shape,
          kind: 'isometric-router',
          text: 'Router',
          style: { labelPosition: 'below' },
        },
        {
          ...next,
          kind: 'isometric-laptop',
          text: 'Notebook',
          style: { labelPosition: 'below' },
        },
      ],
      connections: [
        {
          ...edge,
          layer: 'wires',
          arrow: false,
          lineStyle: 'dashed',
          style: { stroke: '#4070ff' },
        },
      ],
    };
    const [plan] = assistantPlans(access, [network], uuid, now);
    const history = new StudioHistory();
    const project = history.workspace(plan);
    const [original, added] = project.documents[1].pages;
    expect(project.documents[0]).toEqual(base.documents[0]);
    expect(original).toEqual(target);
    expect(activePageId(plan.after)).toBe(added.id);
    expect(activePageId(project)).toBe(target.id);
    expect(added.layers[1].parentId).toBe(added.layers[0].id);
    expect(added.nodes.map((n) => n.kind)).toEqual([
      'isometric-router',
      'isometric-laptop',
    ]);
    expect(resolveAppearance(added.nodes[1]).labelPosition).toBe('below');
    expect(readConnection(added.connections[0]).lineStyle).toBe('dashed');
    expect(JSON.parse(plan.changes[0].details)).toMatchObject(network);
    const saved = await importProject(await exportProject(project));
    expect(saved.documents).toEqual(project.documents);
    const undo = history.travel(project, '', target.id, 'undo', now);
    expect(undo.documents).toEqual(base.documents);
    expect(undo.manifest.requiredFeatures).toEqual(
      base.manifest.requiredFeatures,
    );
    expect(() =>
      assistantPlans(access, [{ ...network, page: 'p2' }], uuid, now),
    ).toThrow();
  });
  it('keeps plain table cells editable and rejects formulas and unsupported rich content', () => {
    const regions = {
      version: 1,
      type: 'table',
      headerRow: true,
      cells: [
        ['ID', 'Name'],
        ['1', 'Router'],
      ],
    };
    const table = (extra: object) =>
      workbook({
        ...page,
        shapes: [
          {
            id: 'assets',
            layer: layer.id,
            kind: 'table',
            x: 10,
            y: 10,
            width: 280,
            height: 160,
            regions: { ...regions, ...extra },
          },
        ],
        connections: [],
      });
    const project = assistantProject(table({}), uuid, now);
    expect(
      readTextRegions(project.documents[0].pages[0].nodes[0]),
    ).toMatchObject(regions);
    for (const patch of [
      { formulas: [['=A1']] },
      { cellRichText: [] },
      { links: [] },
    ])
      expect(() => assistantProject(table(patch), uuid, now)).toThrow();
  });
  it('opens on a visible shape when the minimum zoom cannot frame the page', () => {
    const sparse = {
      ...page,
      shapes: [shape, { ...next, x: 100000 }],
      connections: [],
    };
    const [opened] = assistantProject(workbook(sparse), uuid, now).documents[0]
      .pages;
    expect(opened.viewport).toMatchObject({ x: 80, y: 40, zoom: 1 });
    expect(opened.nodes[1].geometry.x).toBe(100000);
  });
  it.each([
    { shapes: [], connections: [] },
    { connections: [{ ...edge, style: { fill: '#112233' } }] },
    { pageId: uuid() },
    { layers: [{ ...layer, visible: false }] },
    { layers: [{ ...layer, locked: true }] },
    { layers: [{ ...layer, parent: 'missing' }] },
    { layers: [{ ...layer, title: '\u202eHidden' }] },
    { shapes: [shape, shape] },
    { shapes: [{ ...shape, x: 1000001 }, next] },
    { shapes: [{ ...shape, kind: 'artwork' }, next] },
    { shapes: [{ ...shape, kind: 'data-chart' }, next] },
    { shapes: [{ ...shape, link: 'https://example.org' }, next] },
    { shapes: [{ ...shape, assetIds: [uuid()] }, next] },
    { shapes: [{ ...shape, style: { opacity: 0 } }, next] },
    { shapes: [{ ...shape, style: { fontFamily: 'private' } }, next] },
    { shapes: [{ ...shape, style: { fill: 'url(external)' } }, next] },
    { shapes: [{ ...shape, style: { textColor: 'none' } }, next] },
    { shapes: [{ ...shape, text: 'A\u2066B' }, next] },
    { connections: [{ ...edge, from: { shape: 'n1' } }] },
    { connections: [{ ...edge, from: { x: 0, y: 0 } }] },
    { connections: [{ ...edge, style: { strokeWidth: 0 } }] },
    { connections: [{ ...edge, label: 'A\u2069B' }] },
    {
      shapes: Array.from({ length: 251 }, (_, i) => ({
        ...shape,
        id: 'a' + i,
      })),
      connections: [],
    },
    { text: 'Unknown field' },
  ])('refuses inaccessible or external data atomically, case %#', (patch) => {
    const invalid = { ...page, ...patch };
    expect(() =>
      assistantProject(workbook(page, invalid), uuid, now),
    ).toThrow();
    const p = createProject('Safe', uuid, now);
    const snapshot = structuredClone(p);
    const scope = assistantScope([
      { project: p, pages: [p.documents[0].pages[0].id] },
    ]);
    expect(() =>
      assistantPlans(
        scope,
        [
          { op: 'renamePage', page: 'p1', title: 'Should not change' },
          { op: 'diagram', page: 'p1', ...invalid },
        ],
        uuid,
        now,
      ),
    ).toThrow();
    expect(p).toEqual(snapshot);
  });
});

describe('reviewing provider shorthand for a new native page', () => {
  const blank = { op: 'newPage', title: page.title };
  const diagram = { op: 'diagram', ...page };
  const reply = (...actions: unknown[]) => JSON.stringify({ actions });
  const active = createProject('Active', uuid, now);
  const inactive = createProject('Other', uuid, now);
  const all = [inactive, active].map((project) => ({
    project,
    pages: [activePageId(project)],
  }));
  const scope = assistantScope(all, active);
  const plans = (raw: string, context = scope) => {
    const proposal = parseActionProposal(raw, context)!;
    return assistantPlans(context, proposal.actions, uuid, now);
  };

  it('offers a single untargeted blank page for review only on a shared active page', () => {
    expect(parseActionProposal(reply(blank), scope)).toEqual({
      standalone: false,
      actions: [{ ...blank, page: 'p2' }],
    });
    const [plan] = plans(reply(blank));
    expect(plan.before).toBe(active);
    expect(plan.after.documents[0].pages[1].title).toBe(blank.title);
    expect(() =>
      plans(reply(blank), assistantScope([all[0]], active)),
    ).toThrow();
    expect(() => plans(reply(blank, blank))).toThrow();
    expect(() => plans(reply({ ...blank, page: null }))).toThrow();
    expect(() => plans(reply({ ...blank, page: 'p99' }))).toThrow();
    expect(() => plans(reply({ ...blank, extra: true }))).toThrow();
  });

  it('only converts an exact page tool with one plain title for review', () => {
    const tool = [
      '<tool_call>',
      '<function=tool>',
      '<parameter=action>',
      'newPage',
      '</parameter>',
      '<parameter=title>',
      'Firmennetzwerk',
      '</parameter>',
      '</function>',
      '</tool_call>',
    ].join('\n');
    const action = { op: 'newPage', title: 'Firmennetzwerk' };
    for (const raw of [
      tool,
      tool.replaceAll('\n', ''),
      tool.replaceAll('\n', '\r\n'),
    ]) {
      const json = readPageTool(raw)!;
      expect(json).toBe(reply(action));
      expect(parseActionProposal(json, scope)).toEqual({
        actions: [{ ...action, page: 'p2' }],
        standalone: false,
      });
    }
    for (const raw of [
      tool.replace('newPage', 'workspace'),
      tool.replace('newPage', 'deletePage'),
      tool.replace('Firmennetzwerk', '<tag/>'),
      tool.replace('Firmennetzwerk', 'A\nB'),
      tool.replace('Firmennetzwerk', ' '),
      tool.replace('Firmennetzwerk', 'x'.repeat(257)),
      tool.replace('Firmennetzwerk', 'A</parameter><parameter=title>B'),
      tool.slice(0, -1),
      tool + '\n' + tool,
      'Example:\n' + tool,
      '<tool_call>{"name":"x"}\n</tool_call>',
    ])
      expect(readPageTool(raw)).toBeNull();
    expect(readPageTool('What does <tool_call> mean?')).toBeUndefined();
    expect(
      readPageTool(reply({ ...action, title: '<tool_call>' })),
    ).toBeUndefined();
  });

  it('uses the granted active page, even when it is not the first project, only after review', () => {
    expect(
      JSON.parse(scope.payload).pages.filter(
        (p: { active?: boolean }) => p.active,
      ),
    ).toMatchObject([{ page: 'p2' }]);
    for (const raw of [
      reply(diagram),
      reply(blank, diagram),
      reply({ ...blank, page: 'p2' }, { ...diagram, page: 'p2' }),
    ]) {
      expect(parseActionProposal(raw, scope)).toEqual({
        standalone: false,
        actions: [{ ...diagram, page: 'p2' }],
      });
      const [plan] = plans(raw);
      expect(plan.before).toBe(active);
      expect(plan.changes).toHaveLength(1);
      expect(plan.after.documents[0].pages).toHaveLength(2);
      expect(plan.after.documents[0].pages[0]).toEqual(
        active.documents[0].pages[0],
      );
    }
    const explicit = reply({ ...diagram, page: 'p2' });
    expect(parseActionProposal(explicit, scope)?.standalone).toBe(true);
    for (const context of [
      assistantScope(all),
      assistantScope(all, structuredClone(active)),
      assistantScope([all[0]], active),
    ])
      expect(() => plans(reply(blank, diagram), context)).toThrow();
  });

  it('strictly repairs malformed style keys and a redundant closing pair for review without editing quoted text', () => {
    const text = 'Quoted "style={"';
    const raw = reply(blank, {
      ...diagram,
      shapes: [
        { ...shape, text },
        { ...next, style: { strokeDasharray: '5,5' } },
      ],
      connections: [
        { ...edge, style: { strokeWidth: 1.5, strokeDasharray: '5,5' } },
      ],
    });
    const broken = raw.replaceAll('"style":{', '"style={');
    const indented = broken.replaceAll(',"style={', ',\n    "style={');
    for (const response of [raw, broken, indented, raw + ']}', broken + ']}']) {
      expect(parseActionProposal(response, scope)?.standalone).toBe(false);
      const [plan] = plans(response);
      const added = plan.after.documents[0].pages[1];
      const json = JSON.parse(pageCode(added).text);
      expect(json.layers).toMatchObject([
        { title: 'Frames' },
        { title: layer.title },
      ]);
      expect(json.connections[0].layer).toBe(json.layers[1].id);
      expect(json.shapes).toMatchObject([
        {
          text: next.text,
          layer: json.layers[0].id,
          style: { labelPosition: 'above' },
        },
        { text, style: shape.style },
      ]);
      expect(json.connections).toMatchObject([
        { lineStyle: 'dashed', style: { strokeWidth: 1.5 } },
      ]);
    }
    for (const invalid of [
      broken + ']}]}',
      broken + ']} trailing text',
      broken.replace('"id":"a"', '"id":"a","id":"a"'),
      broken.replace('"style={', '"link":"external","style={'),
      broken.replace('5,5', 'url(external)'),
      broken.replace('"layer":"base"', '"layer":"frames"'),
      broken.replace('"op":"newPage"', '"op":"renamePage","page":"p2"'),
      broken.replace('"format":"json"', '"format":"md"'),
      broken.slice(0, -2),
    ])
      expect(() => plans(invalid)).toThrow();
    expect(() => parseActionProposal(broken)).toThrow();
  });

  it('never infers permission for another operation, page, conflicting title or extra field', () => {
    for (const raw of [
      reply({ op: 'newDocument', title: 'No' }),
      reply({ op: 'renamePage', title: 'No' }),
      reply({ ...blank, title: 'Other' }, diagram),
      reply({ ...blank, page: 'p1' }, diagram),
      reply(blank, { ...diagram, page: 'p9' }),
      reply({ ...blank, page: null }, diagram),
      reply({ ...blank, extra: true }, diagram),
      reply(blank, { ...diagram, extra: true }),
      reply(blank, { ...diagram, layers: [{ ...layer, visible: false }] }),
      reply(blank, diagram, { op: 'renamePage', page: 'p2', title: 'No' }),
    ])
      expect(() => plans(raw)).toThrow();
  });
});
