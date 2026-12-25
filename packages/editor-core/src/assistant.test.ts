import { describe, it, expect } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  type Project,
} from '@koxora/project';
import {
  assistantScope,
  assistantProject,
  diagramSource,
  assistantPlans,
  parseActionProposal,
  applyWorkbook,
  compileDiagram,
  StudioHistory,
  copyTemplateProject,
  readTextRegions,
  resolveAppearance,
} from './index';

const uuid = () => crypto.randomUUID();
const now = '2026-06-05T00:00:00.000Z';
const make = () =>
  compileDiagram(
    {
      format: 'mmd',
      text: 'flowchart LR\n%% internal only\nA[Plan] --> B[Build]',
    },
    true,
    'First',
    uuid,
    now,
  );
const sheet = (p: Project) => p.documents[0].pages[0];
const all = (project: Project) => ({
  project,
  pages: project.documents.flatMap((d) => d.pages.map((p) => p.id)),
});
const propose = (p: Project, actions: unknown) =>
  assistantPlans(assistantScope([all(p)]), actions, uuid, now)[0];
describe('scoped workspace assistant', () => {
  it('stages the active project rename with its page edits without consuming Undo on a failed save', () => {
    const project = make();
    const history = new StudioHistory();
    const rename = { op: 'renameProject', page: 'p1', title: 'Revised' };
    expect(
      propose(project, [{ ...rename, title: project.manifest.title }]),
    ).toBeUndefined();
    const staged = history.prepareWorkspace(
      propose(project, [
        rename,
        { op: 'label', page: 'p1', id: 'n1', text: 'Approved' },
      ]),
    );
    expect(history.status().undo).toBe(0);
    expect(staged.project.manifest.title).toBe('Revised');
    expect(diagramSource(sheet(staged.project))?.text).toContain('Approved');
    staged.commit();
    expect(history.status().undo).toBe(1);
    const undone = history.travel(staged.project, '', '', 'undo', now);
    expect(undone.manifest.title).toBe(project.manifest.title);
    expect(undone.documents).toEqual(project.documents);
    expect(history.travel(undone, '', '', 'redo', now).manifest.title).toBe(
      'Revised',
    );
    const manual = {
      ...staged.project,
      manifest: { ...staged.project.manifest, title: 'Manual' },
    };
    expect(history.travel(manual, '', '', 'undo', now).manifest.title).toBe(
      'Manual',
    );
  });
  it('retains a title-only undo entry and rejects oversized edits before committing', () => {
    const project = make();
    const plan = propose(project, [
      { op: 'renameProject', page: 'p1', title: 'New' },
    ]);
    expect(() => new StudioHistory(100, 1).prepareWorkspace(plan)).toThrow();
    const history = new StudioHistory();
    const staged = history.prepareWorkspace(plan);
    staged.commit();
    expect(
      history.travel(staged.project, '', '', 'undo', now).manifest.title,
    ).toBe(project.manifest.title);
  });
  it('keeps deletion plans review-only and protects unshared and last pages', () => {
    const project = applyWorkbook(
      make(),
      { type: 'newDocument', title: 'Second' },
      uuid,
      now,
    );
    const scope = assistantScope([all(project)]);
    const deletion = { op: 'deleteProject', page: 'p1' };
    expect(() => assistantPlans(scope, [deletion], uuid, now)).toThrow();
    const [trash] = assistantPlans(scope, [deletion], uuid, now, true);
    expect(trash.deletion).toBe(true);
    expect(trash.after).toBe(project);
    expect(() => new StudioHistory().prepareWorkspace(trash)).toThrow();
    const remove = { op: 'deleteDocument', page: 'p2' };
    expect(() =>
      assistantPlans(scope, [deletion, remove], uuid, now, true),
    ).toThrow();
    const one = assistantScope([{ project, pages: [sheet(project).id] }]);
    expect(() => assistantPlans(one, [deletion], uuid, now, true)).toThrow();
    expect(() => assistantPlans(one, [remove], uuid, now, true)).toThrow();
    expect(() =>
      assistantPlans(one, [{ op: 'deletePage', page: 'p1' }], uuid, now, true),
    ).toThrow();
    const [plan] = assistantPlans(scope, [remove], uuid, now, true);
    expect(plan.deletion).toBe(true);
    const history = new StudioHistory();
    const staged = history.prepareWorkspace(plan);
    expect(staged.project.documents).toHaveLength(1);
    staged.commit();
    expect(
      history.travel(staged.project, '', '', 'undo', now).documents,
    ).toEqual(project.documents);
    const [shape] = assistantPlans(
      scope,
      [{ op: 'deleteShape', page: 'p1', id: 'n1' }],
      uuid,
      now,
      true,
    );
    expect(shape.deletion).toBe(true);
    expect(sheet(shape.after).nodes).toHaveLength(1);
    expect(sheet(shape.after).connections).toHaveLength(0);
    for (const text of ['', ' ', '\u200b']) {
      expect(
        propose(project, [{ op: 'label', page: 'p1', id: 'n1', text }])
          .deletion,
      ).toBe(true);
    }
  });
  it('minimizes the outgoing snapshot and rekeys aliases per request', () => {
    const p = make(),
      page = sheet(p);
    page.nodes[0].metadata = { notes: 'internal only' };
    page.nodes[0].geometry.secret = 'internal only';
    page.layers.push({ ...page.layers[0], id: uuid(), visible: false });
    page.nodes[1].layerId = page.layers[1].id;
    const more = applyWorkbook(
      p,
      { type: 'newPage', documentId: p.documents[0].id, title: 'private page' },
      uuid,
      now,
    );
    const scope = assistantScope([{ project: more, pages: [page.id] }]);
    expect(scope.payload).toContain('Plan');
    expect(scope.payload).not.toMatch(
      /internal only|private page|Build|[a-f0-9]{8}-/,
    );
    expect(JSON.parse(scope.payload).pages[0].connections).toEqual([]);
    for (const op of ['renameDocument', 'renameProject'])
      expect(() =>
        assistantPlans(scope, [{ op, page: 'p1', title: 'Hidden' }], uuid, now),
      ).toThrow();
  });
  it('approves edits in two documents as one undoable change and supports a second independent project', async () => {
    let p = make();
    p = applyWorkbook(
      p,
      { type: 'newPage', documentId: p.documents[0].id, title: 'Empty' },
      uuid,
      now,
    );
    p = applyWorkbook(p, { type: 'newDocument', title: 'More' }, uuid, now);
    const other = createProject('Second', uuid, now);
    const snapshot = structuredClone(p);
    const actions = [
      { op: 'renamePage', page: 'p2', title: 'Steps' },
      {
        op: 'shape',
        page: 'p2',
        kind: 'rectangle',
        id: 's1',
        text: 'Alpha',
        x: 10,
        y: 15,
      },
      {
        op: 'shape',
        page: 'p2',
        kind: 'database',
        id: 's2',
        text: 'Beta',
        x: 320,
        y: 15,
      },
      { op: 'connect', page: 'p2', from: 's1', to: 's2', label: 'reads' },
      { op: 'label', page: 'p1', id: 'n1', text: 'Review' },
      { op: 'move', page: 'p1', id: 'n2', dx: 100, dy: -10 },
      { op: 'color', page: 'p1', id: 'n2', fill: '#b1b1b1' },
      { op: 'stack', page: 'p1', id: 'n1', position: 'front' },
      { op: 'tidy', page: 'p2' },
      { op: 'renameDocument', page: 'p3', title: 'Archive' },
      {
        op: 'diagram',
        page: 'p3',
        format: 'mmd',
        text: 'classDiagram\nA <|-- B',
        title: 'Design',
      },
      { op: 'duplicatePage', page: 'p1', title: 'Backup' },
      { op: 'newDocument', page: 'p4', title: 'Empty' },
      { op: 'newPage', page: 'p4', title: 'Start' },
      { op: 'renameProject', page: 'p4', title: 'New' },
    ];
    const [first, second] = assistantPlans(
      assistantScope([all(p), all(other)]),
      parseActionProposal(
        'Proposal\n' +
          String.fromCharCode(96).repeat(3) +
          'json\n' +
          JSON.stringify({ actions }) +
          '\n' +
          String.fromCharCode(96).repeat(3),
      )?.actions,
      uuid,
      now,
    );
    expect(p).toEqual(snapshot);
    expect(first.changes).toHaveLength(12);
    expect(first.changes[0].summary).toBe('Steps');
    expect(first.changes[3].summary).toBe('Alpha → Beta · reads');
    expect(first.changes[4].summary).toBe('Plan → Review');
    expect(first.changes[7].position).toBe('front');
    expect(second.changes.map((item) => item.summary)).toEqual([
      'Empty',
      'Start',
      'New',
    ]);
    expect(first.after.documents[0].pages[1].connections).toHaveLength(1);
    expect(first.after.documents[1].pages[1].nodes).toHaveLength(2);
    expect(second.after.manifest.title).toBe('New');
    expect(second.after.documents).toHaveLength(2);
    const copy = copyTemplateProject(second.after, uuid, now);
    expect(copy.manifest.projectId).not.toBe(other.manifest.projectId);
    expect(other.manifest.title).toBe('Second');
    const history = new StudioHistory();
    expect(() => history.workspace(second)).toThrow();
    const next = history.workspace(first);
    const undo = history.travel(next, '', sheet(next).id, 'undo', now);
    expect(undo.documents).toEqual(p.documents);
    expect(undo.manifest.requiredFeatures).toEqual(p.manifest.requiredFeatures);
    const redo = history.travel(undo, '', sheet(next).id, 'redo', now);
    expect(redo.documents).toEqual(next.documents);
    expect((await importProject(await exportProject(redo))).documents).toEqual(
      next.documents,
    );
  });
  it('applies table edits by visible coordinates', () => {
    const p = compileDiagram(
      { format: 'mmd', text: 'erDiagram\nREADER {\nint id PK\n}' },
      true,
      'Schema',
      uuid,
      now,
    );
    const action = {
      op: 'cell',
      page: 'p1',
      id: 'n1',
      row: 2,
      column: 1,
      text: 'code',
    };
    const result = propose(p, [action]);
    expect(result.changes[0].summary).toMatch(/^\[2, 1\] .+ → code$/);
    expect(readTextRegions(sheet(result.after).nodes[0])).toMatchObject({
      cells: [expect.anything(), ['code', expect.any(String)]],
    });
    expect(() => propose(p, [{ ...action, row: 1, column: 2 }])).toThrow();
  });
  it.each([
    { op: 'account', page: 'p1' },
    { op: 'deletePage', page: 'p1' },
    { op: 'tool', name: 'shell' },
    { op: 'renamePage', page: 'p9', title: 'Wrong' },
    { op: 'renamePage', page: 'p1', title: 'Wrong', hidden: true },
    { op: 'move', page: 'p1', id: 'n1', dx: 1e11, dy: 1 },
    { op: 'label', page: 'p1', id: 'n55', text: 'outside' },
    { op: 'constructor', page: 'p1' },
    { op: 'color', page: 'p1', id: 'n1', fill: 'url(http://example.invalid)' },
    { op: 'stack', page: 'p1', id: 'n1', position: 'unknown' },
  ])(
    'rejects the whole batch for $op with invalid scope or parameters',
    (bad) => {
      const p = make(),
        before = structuredClone(p);
      expect(() =>
        propose(p, [{ op: 'newPage', page: 'p1', title: 'Valid' }, bad]),
      ).toThrow();
      expect(p).toEqual(before);
    },
  );
  it('rejects locked shapes, empty or overlong scopes and ambiguous tool results', () => {
    const p = make();
    sheet(p).layers[0].locked = true;
    expect(() =>
      propose(p, [{ op: 'label', page: 'p1', id: 'n1', text: 'New' }]),
    ).toThrow();
    expect(() => assistantScope([])).toThrow();
    expect(() => assistantScope([all(p), all(p)])).toThrow();
    expect(() => assistantScope([{ project: p, pages: ['bad'] }])).toThrow();
    expect(() => parseActionProposal('{}')).toThrow();
    expect(() =>
      parseActionProposal(JSON.stringify({ actions: new Array(33).fill({}) })),
    ).toThrow();
    expect(() =>
      parseActionProposal('{"actions":[{}],"account":true}'),
    ).toThrow();
  });
});
it('preserves aligned rich labels, declines ambiguous formatting and rejects combined instructions', async () => {
  const { applyEdit, readRichText, fromPlainText } = await import('./index');
  const p = make(),
    page = sheet(p);
  const id = page.nodes[0].id;
  const rich = fromPlainText('Plan', 'left');
  rich.paragraphs[0].runs[0].style = { fontWeight: 700 };
  const styled = () =>
    applyEdit(
      p,
      p.documents[0].id,
      page.id,
      { type: 'richText', id, value: rich },
      now,
    );
  const action = { op: 'label', page: 'p1', id: 'n1', text: 'Ship' };
  const result = propose(styled(), [action]);
  expect(
    readRichText(sheet(result.after).nodes[0])?.paragraphs[0],
  ).toMatchObject({
    align: 'left',
    runs: [{ text: 'Ship', style: { fontWeight: 700 } }],
  });
  rich.paragraphs[0].runs.push({ text: ' more', style: {} });
  expect(() => propose(styled(), [action])).toThrow();
  expect(propose(styled(), [{ ...action, text: 'Plan more' }])).toBeUndefined();
  const fence = String.fromCharCode(96).repeat(3);
  const block =
    fence + 'json\n' + JSON.stringify({ actions: [action] }) + '\n' + fence;
  expect(() => parseActionProposal(block + '\n' + block)).toThrow();
});
it('only identifies a whole reply as a standalone action proposal', () => {
  const actions = [{ op: 'renamePage', page: 'p1', title: 'Example' }];
  const raw = JSON.stringify({ actions });
  const fence = '```';
  const block = [fence + 'json', raw, fence].join('\r\n');
  for (const reply of [raw, block, '  ' + block + '\n']) {
    expect(parseActionProposal(reply)).toEqual({ actions, standalone: true });
  }
  for (const reply of [
    'Example:\n' + block,
    block + '\nFor review only.',
    [fence + 'json', raw, '  ' + fence].join('\n'),
  ]) {
    expect(parseActionProposal(reply)).toEqual({ actions, standalone: false });
  }
  const multiple = [' ```json', '{}', ' ```', 'Example only:', block].join(
    '\n',
  );
  expect(() => parseActionProposal(multiple)).toThrow();
  expect(() => parseActionProposal(fence + 'json\n' + raw)).toThrow();
  expect(() =>
    parseActionProposal(raw.replace('"op":', '"op":"tool","op":')),
  ).toThrow();
});
it('limits outgoing text and geometry to the native renderer and rejects ineffective fill changes', () => {
  const p = make(),
    page = sheet(p);
  page.nodes[0].content.text = 'a'.repeat(4096) + 'never send';
  page.nodes[1].geometry.x = 1e13;
  page.nodes[1].content.text = 'never send';
  expect(assistantScope([all(p)]).payload).not.toContain('never send');
  page.nodes[0].kind = 'table';
  page.nodes[0].content.text = 'never send';
  expect(assistantScope([all(p)]).payload).not.toContain('never send');
  const proposal = [
    {
      op: 'shape',
      kind: 'text',
      page: 'p1',
      id: 's1',
      text: 'Note',
      x: 10,
      y: 15,
    },
    { op: 'color', page: 'p1', id: 's1', fill: '#fe0011' },
  ];
  expect(() => propose(make(), proposal)).toThrow();
});
describe('generated workbooks', () => {
  const network = (text: string) => ({
    op: 'createProject',
    title: 'Heimnetzwerk',
    documents: [
      {
        title: 'Netzwerk',
        pages: [{ title: 'Topologie', format: 'mmd', text }],
      },
    ],
  });
  it('only recovers a complete unclosed JSON fence for one reviewable project', () => {
    const actions = [network('flowchart LR\nR[Router] --> W[WLAN]')];
    const raw = JSON.stringify({ actions });
    const opener = '  ```json\r\n';
    const reply = 'Servus!\r\n' + opener + raw;
    for (const text of [opener + raw, reply, reply + '\r\n  ```']) {
      expect(parseActionProposal(text)).toEqual({ actions, standalone: false });
    }
    for (const text of [
      reply.slice(0, -1),
      reply + '\n' + raw,
      reply + '\nMore text',
      opener + JSON.stringify({ actions: [...actions, ...actions] }),
      opener + JSON.stringify({ actions: [{ op: 'tool', name: 'fit' }] }),
    ])
      expect(() => parseActionProposal(text)).toThrow();
  });
  it('imports node paint by source ID and keeps a portable, editable flowchart', async () => {
    const graph = 'flowchart LR\nR[Router] --> D[Client]\nR --> W[Client]';
    const action = network(
      [
        graph,
        'style W fill:#ccf',
        'style R fill:#f96,stroke:#333,stroke-width:2px',
        'style D fill: #bbbbbb, stroke-width: 4px',
      ].join('\n'),
    );
    const p = assistantProject(action, uuid, now);
    const page = sheet(await importProject(await exportProject(p)));
    expect(page.nodes.map((node) => resolveAppearance(node))).toMatchObject([
      { fill: '#ff9966', stroke: '#333333', strokeWidth: 2, textColor: 'auto' },
      { fill: '#bbbbbb', strokeWidth: 4 },
      { fill: '#ccccff' },
    ]);
    expect(page.connections).toHaveLength(2);
    expect(diagramSource(page)).toEqual({ format: 'mmd', text: graph });
    expect(() =>
      compileDiagram(
        { format: 'mmd', text: action.documents[0].pages[0].text },
        true,
        'Test',
        uuid,
        now,
      ),
    ).toThrow();
  });
  it.each([
    'style R fill:url(external)',
    'style R fill:#fff, stroke-width:33px',
    'style R fill:#ffff',
    'style R fill:#fff,fill:#ccc',
    'style R fill:#fff\nstyle R stroke:#ccc',
    'style Missing fill:#000',
    'style R fill:#fff,opacity:0',
    'click R "https://example.com"',
  ])(
    'rejects unsupported, ambiguous and unknown node style directives (%s)',
    (directive) => {
      const action = network(
        'flowchart LR\nR[Router] --> W[WLAN]\n' + directive,
      );
      expect(() => assistantProject(action, uuid, now)).toThrow();
    },
  );
  const page = {
    title: 'Requirements',
    format: 'md',
    text: '# Overview\n## Scope',
  };
  const doc = {
    title: 'Planning',
    pages: [
      page,
      { title: 'Flow', format: 'dot', text: 'digraph G { a -> b; }' },
    ],
  };
  const proposal = {
    op: 'createProject',
    title: 'New project',
    documents: [
      doc,
      {
        title: 'Design',
        pages: [
          {
            title: 'Schema',
            format: 'mmd',
            text: 'erDiagram\nREADER ||--o{ LOAN : owns',
          },
        ],
      },
    ],
  };
  it('creates independent portable projects without using an existing workspace', async () => {
    const p = assistantProject(proposal, uuid, now);
    const other = assistantProject(proposal, uuid, now);
    expect(p.manifest.projectId).not.toBe(other.manifest.projectId);
    expect(sheet(p).id).not.toBe(sheet(other).id);
    const fresh = await importProject(await exportProject(p));
    expect(fresh.documents.map((d) => d.title)).toEqual(['Planning', 'Design']);
    expect(fresh.documents.map((d) => d.pages.length)).toEqual([2, 1]);
    expect(fresh.documents[1].pages[0].nodes[0].kind).toBe('table');
    expect(diagramSource(sheet(fresh))).toEqual({
      format: 'md',
      text: page.text,
    });
  });
  it.each([
    { title: ' ' },
    { title: 'bad\nname' },
    { account: 'admin' },
    { documents: [] },
    { documents: new Array(13).fill(doc) },
    { documents: [{ ...doc, pages: [] }] },
    { documents: [{ ...doc, pages: new Array(33).fill(page) }] },
    { documents: [{ ...doc, pages: [{ ...page, id: uuid() }] }] },
    {
      documents: [
        doc,
        { title: 'Broken', pages: [{ ...page, text: '<script>' }] },
      ],
    },
    { documents: [{ ...doc, files: {} }] },
  ])(
    'rejects the entire project when a nested value is invalid',
    (overrides) => {
      expect(() =>
        assistantProject({ ...proposal, ...overrides }, uuid, now),
      ).toThrow();
    },
  );
});
