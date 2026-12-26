import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { exportProject, importProject } from '@koxora/project';
import {
  editSchedule,
  scheduleTasks,
  compileDiagram,
  exportSchedule,
  StudioHistory,
  ganttSource,
  canUpdateDiagram,
  type DiagramChange,
} from './index';

const sample = readFileSync(
  new URL('../../../docs/examples/campus-schedule.mmd', import.meta.url),
  'utf8',
);
const uuid = () => crypto.randomUUID();
const now = '2026-03-26T14:00:00.000Z';
const make = (text = sample) =>
  compileDiagram({ format: 'mmd', text }, true, 'Campus', uuid, now);

it('moves both branches and the join once across DST, preserves task IDs and undoes the schedule', async () => {
  const text = '%% private local note\r\n' + sample.replaceAll('\n', '\r\n');
  const p = make(text),
    page = p.documents[0].pages[0];
  const before = scheduleTasks(text);
  expect(before[4].start).toBe('2027-04-01');
  const { line, from } = before[0],
    to = '7d';
  const after = editSchedule(text, line, from, to);
  expect(after.tasks.map((t) => t.start)).toEqual([
    '2027-03-26',
    '2027-04-02',
    '2027-04-02',
    '2027-04-05',
    '2027-04-06',
    '2027-04-15',
  ]);
  expect(after.tasks[5]).toEqual(before[5]);
  expect(after.text).toBe(text.replace('2d', '7d'));
  const history = new StudioHistory();
  const change: DiagramChange = {
    pageId: page.id,
    source: { format: 'mmd', text: after.text },
    destination: 'current',
    remember: true,
    title: page.title,
    schedule: { base: page, line, from, to },
  };
  const next = history.diagram(p, change, uuid, now);
  const reopened = await importProject(await exportProject(next));
  const result = reopened.documents[0].pages[0];
  expect(ganttSource(result)).toBe(after.text);
  expect(canUpdateDiagram(reopened, result)).toBe(true);
  const ids = (nodes: typeof page.nodes) =>
    nodes
      .filter((n) => String(n.content.text).includes('\n') || !n.content.text)
      .map((n) => n.id);
  expect(ids(result.nodes)).toEqual(ids(page.nodes));
  const exported = exportSchedule(reopened, result)!;
  expect(exported).not.toContain('private');
  expect(scheduleTasks(exported).map((t) => t.start)).toEqual(
    after.tasks.map((t) => t.start),
  );
  expect(() => history.diagram(next, change, uuid, now)).toThrow();
  expect(history.travel(next, '', page.id, 'undo', now).documents).toEqual(
    p.documents,
  );
  page.nodes[0].geometry.x++;
  expect(exportSchedule(p, page)).toBeNull();
  expect(() => history.diagram(p, change, uuid, now)).toThrow();
});
it('supports forward predecessors and keeps a fixed end date or rejects the conflict', () => {
  const text =
    'gantt\nReview :b, after a, 2028-03-03\nSetup :a, 2028-02-28, 2d';
  expect(scheduleTasks(text)[0]).toMatchObject({
    start: '2028-03-01',
    end: '2028-03-03',
  });
  expect(editSchedule(text, 3, '2028-02-28', '3d').tasks[0]).toMatchObject({
    start: '2028-03-02',
    end: '2028-03-03',
  });
  expect(() => editSchedule(text, 3, '2028-02-28', '4d')).toThrowError(
    expect.objectContaining({ problem: 'constraint' }),
  );
});
it.each([
  ['after config', 'cycle'],
  ['after unknown', 'missing'],
  ['after test test', 'duplicate'],
  ['2027-02-29', 'date'],
  ['2027-03-29, 1d\nAdded :dummy', 'constraint'],
])('rejects invalid constraints %s', (value, problem) => {
  expect(() => editSchedule(sample, 5, value, '1d')).toThrowError(
    expect.objectContaining({ problem }),
  );
});
it('disallows implicit task reassignment and keeps the upper boundary a four-digit date', () => {
  const first = 'gantt\nA :a, 2027-01-01, 2d\nB :b, after a, 2d';
  const p = make(first),
    base = p.documents[0].pages[0];
  expect(() =>
    new StudioHistory().diagram(
      p,
      {
        pageId: base.id,
        title: base.title,
        source: {
          format: 'mmd',
          text: 'gantt\nB :b, after a, 2d\nA :a, 2027-01-01, 2d',
        },
        live: { base, group: 'test' },
        remember: true,
        destination: 'current',
      },
      uuid,
      now,
    ),
  ).toThrow();
  const end = make('\uFEFF\n gantt  \nGate :milestone, gate, 9999-12-31, 0d'),
    page = end.documents[0].pages[0];
  expect(exportSchedule(end, page)).toMatch(/^gantt\n/u);
  expect(
    page.nodes.some((n) => String(n.content.text).includes('+010000')),
  ).toBe(false);
});
