import { describe, expect, it } from 'vitest';
import { createProject } from '@koxora/project';
import {
  assistantPlans,
  hasToolCalls,
  assistantProject,
  assistantScope,
  parseActionProposal,
  type AssistantOperation,
} from './index';

const uuid = () => crypto.randomUUID();
const now = '2026-06-05T00:00:00.000Z';
const project = createProject('Example', uuid, now);
const scope = assistantScope(
  [{ project, pages: [project.documents[0].pages[0].id] }],
  project,
);
const page = 'p1';
const native = {
  title: 'R&D',
  format: 'json',
  layers: [{ id: 'base', title: 'Content' }],
  shapes: [
    {
      id: 'r',
      layer: 'base',
      kind: 'rectangle',
      x: 0,
      y: 0,
      width: 120,
      height: 60,
      text: '<A>',
    },
  ],
  connections: [],
};
const cases = {
  createProject: {
    title: 'Office',
    documents: [{ title: 'IT', pages: [native] }],
  },
  tool: { name: 'workspace' },
  renameProject: { page, title: 'Research & Development' },
  renameDocument: { page, title: 'Reports' },
  renamePage: { page, title: 'Archive' },
  newDocument: { page, title: 'Planning' },
  newPage: { page, title: 'Network' },
  duplicatePage: { page, title: 'Copy' },
  deleteProject: { page },
  deleteDocument: { page },
  deletePage: { page },
  deleteShape: { page, id: 'n1' },
  diagram: { page, ...native },
  shape: { page, id: 's1', kind: 'rectangle', x: -0.5, y: 10, text: '001' },
  connect: { page, from: 's1', to: 's2', label: '  true  ' },
  move: { page, id: 'n1', dx: -42, dy: 3.25 },
  label: { page, id: 'n1', text: 'first\nsecond &lt; & <tag>' },
  cell: { page, id: 'n1', row: 1, column: 2, text: 'false' },
  color: { page, id: 'n1', fill: '#abcdef' },
  stack: { page, id: 'n1', position: 'forward' },
  tidy: { page },
} satisfies Record<
  AssistantOperation | 'createProject' | 'tool',
  Record<string, unknown>
>;

function call(values: Record<string, unknown>, fn = 'tool') {
  const params = Object.entries(values).map(([field, value]) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return (
      '<parameter=' +
      field +
      '>' +
      text.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</parameter>'
    );
  });
  return (
    '<tool_call><function=' +
    fn +
    '>' +
    params.join('\n') +
    '</function></tool_call>'
  );
}

describe('literal tool calls in a model reply', () => {
  it('recognizes explicit command names and preserves long workbook titles', () => {
    const raw = '\uFEFF\u00A0' + call({ name: 'fit' });
    expect(hasToolCalls(raw)).toBe(true);
    expect(parseActionProposal(raw)).toEqual({
      standalone: true,
      actions: [{ op: 'tool', name: 'fit' }],
    });
    const title = 'a'.repeat(300);
    const result = parseActionProposal(
      call({ page, title }, 'newPage'),
      scope,
    )!;
    const [plan] = assistantPlans(scope, result.actions, uuid, now);
    expect(plan.after.documents[0].pages[1].title).toBe(title);
  });

  it('distinguishes parameter framing from an intentional leading or trailing newline', () => {
    for (const text of ['\nFirst', 'Last\n', '  ', '000', 'true', '[]']) {
      const reply = call({ page, id: 'n1', text }, 'label');
      expect(parseActionProposal(reply, scope)?.actions[0].text).toBe(text);
    }
    const block = call({ page, id: 'n1', text: '\nOne\nTwo\n' }, 'label');
    expect(parseActionProposal(block, scope)?.actions[0].text).toBe('One\nTwo');
    expect(
      parseActionProposal(block.replaceAll('\n', '\r\n'), scope)?.actions[0]
        .text,
    ).toBe('One\r\nTwo');
  });

  it.each(Object.entries(cases))(
    'preserves the JSON proposal for %s',
    (op, fields) => {
      const json = JSON.stringify({ actions: [{ op, ...fields }] });
      const parsed = parseActionProposal(
        call({ action: op, ...fields }),
        scope,
      );
      expect(parsed).toEqual(parseActionProposal(json, scope));
      expect(parsed?.standalone).toBe(true);
      expect(parseActionProposal(call(fields, op), scope)).toEqual(parsed);
    },
  );

  it('creates a project with native nested arrays without sharing a current page', () => {
    const proposal = parseActionProposal(
      call(cases.createProject, 'createProject'),
    )!;
    const created = assistantProject(proposal.actions[0], uuid, now);
    const sheet = created.documents[0].pages[0];
    expect(sheet.title).toBe('R&D');
    expect(sheet.nodes[0].content.text).toBe('<A>');
  });

  it('resolves new shape IDs before connecting them and requires review for clearing a label', () => {
    const batch = [
      call(cases.shape, 'shape'),
      call({ action: 'shape', ...cases.shape, x: 250, id: 's2' }),
      call({ op: 'connect', ...cases.connect }),
      call({ action: 'label', page, id: 's2', text: '' }),
    ].join('\n');
    const proposal = parseActionProposal(batch, scope)!;
    const [plan] = assistantPlans(scope, proposal.actions, uuid, now, true);
    expect(plan.deletion).toBe(true);
    expect(plan.after.documents[0].pages[0].connections).toHaveLength(1);
    expect(project.documents[0].pages[0].nodes).toHaveLength(0);
  });

  it('keeps multiline source intact and requires review for inferred diagram targets', () => {
    const text = 'classDiagram\nA <|-- B';
    const source = { page, format: 'mmd', title: 'Classes', text };
    expect(
      parseActionProposal(call(source, 'diagram'), scope)?.actions,
    ).toEqual([{ op: 'diagram', ...source }]);
    const result = parseActionProposal(call(native, 'diagram'), scope);
    expect(result).toEqual({
      standalone: false,
      actions: [{ op: 'diagram', page, ...native }],
    });
  });

  it('requires a complete grant and review to move a project to trash', () => {
    const proposal = parseActionProposal(
      call({ page }, 'deleteProject'),
      scope,
    )!;
    expect(() => assistantPlans(scope, proposal.actions, uuid, now)).toThrow();
    const [plan] = assistantPlans(scope, proposal.actions, uuid, now, true);
    expect(plan.deletion).toBe(true);
    expect(plan.after).toBe(project);
  });

  it('rejects invalid batches and enforces the same action and byte limits', () => {
    const valid = call({ action: 'tidy', page });
    expect(parseActionProposal(valid.repeat(32), scope)?.actions).toHaveLength(
      32,
    );
    for (const raw of [
      valid.repeat(33),
      valid + ' '.repeat(256 * 1024),
      valid + valid.slice(0, -1),
      valid + 'Explanation',
      valid + call({ name: 'fit', action: 'tool' }),
      valid + call(cases.createProject, 'createProject'),
      valid + call({ action: 'deletePage' }),
      valid + call({ action: 'unknown', page }),
      valid + call({ action: 'renamePage', page, title: 'A', extra: 'B' }),
      valid + call({ action: 'newPage', page, title: 'A', op: 'deletePage' }),
      valid + call({ op: 'tidy', page }, 'deletePage'),
      valid.replace(
        '<parameter=page>',
        '<parameter=page>p2</parameter><parameter=page>',
      ),
      valid.replace('action', '__proto__'),
      valid.replace('tidy', 'constructor'),
      valid.replace('p1', '<!DOCTYPE data>'),
      valid.replace('p1', '<![CDATA[p1]]>'),
      valid.replace('p1', '<nested/>'),
    ])
      expect(() => parseActionProposal(raw, scope)).toThrow();
  });

  it('rejects ambiguous numeric values and unsafe nested JSON before conversion', () => {
    for (const dx of [
      '01',
      'true',
      '1e500',
      '1.00000000000000001',
      'null',
      '[]',
      '"42"',
      '1,2',
      '',
    ]) {
      expect(() =>
        parseActionProposal(call({ ...cases.move, dx }, 'move'), scope),
      ).toThrow();
    }
    for (const documents of [
      '{}',
      '[{"title":"A","title":"B"}]',
      '[{"x":9007199254740993}]',
      '[] trailing',
      '['.repeat(500),
    ]) {
      expect(() =>
        parseActionProposal(
          call({ title: 'Project', documents }, 'createProject'),
        ),
      ).toThrow();
    }
  });
});
