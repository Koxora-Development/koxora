import { expect, it } from 'vitest';
import {
  listedSteps,
  proposedSteps,
  afterStep,
  stepErrors,
  reviseSteps,
} from './ai-steps';
import type { Reply } from './ai-context';
const reply = (text: string): Reply => ({ text, summary: null, usage: null });
it('only splits explicit lists locally and strictly bounds plan-only replies', () => {
  expect(listedSteps('1. Campus\n2. Add switches')).toEqual([
    'Campus',
    'Add switches',
  ]);
  expect(listedSteps('Campus\nAdd switches')).toBeUndefined();
  expect(proposedSteps(reply('{"steps":["Campus", "Add switches"]}'))).toEqual([
    'Campus',
    'Add switches',
  ]);
  for (const payload of [
    '{"steps":["a","a"]}',
    '{"steps":["Add  a router","Ａdd A Router"]}',
    '{"steps":["Add a router","Add a\u200b router"]}',
    '{"steps":["Campus","Rename p2 to Backup"]}',
    '{"steps":["Campus","Rename __p2__ to Backup"]}',
    '{"steps":["Campus","Move N12"]}',
    '{"steps":["Campus","Delete c8."]}',
    '{"steps":["Campus","Rename \u202e2p"]}',
    '{"steps":["a","b"],"actions":[]}',
    '{"steps":["a","b"],"steps":["c","d"]}',
    '{"steps":["a","b"]',
    '{"actions":[{"op":"createProject"}]}',
    JSON.stringify({ steps: ['a', '世'.repeat(700)] }),
    JSON.stringify({ steps: Array.from({ length: 9 }, (_, i) => String(i)) }),
  ])
    expect(() => proposedSteps(reply(payload))).toThrow();
  for (const extra of [
    { nativeCall: true },
    { interruption: 'truncated' as const },
  ])
    expect(() =>
      proposedSteps({ ...reply('{"steps":["one","two"]}'), ...extra }),
    ).toThrow();
});
it('reports invalid steps in place with the same limits as outgoing requests', () => {
  expect(
    stepErrors([
      '  A  ',
      'Ａ',
      'n1',
      'B\nC',
      '\u034f',
      'x'.repeat(2048),
      '世'.repeat(683),
    ]),
  ).toEqual([
    undefined,
    'ai.stepDuplicate',
    'ai.stepAlias',
    'ai.stepLine',
    'ai.stepLine',
    undefined,
    'ai.stepSize',
  ]);
  expect(() => proposedSteps(reply('{"steps":["First",7]}'))).toThrow();
});
it('keeps the original grant, revisions and finished prompts while revising a paused plan', () => {
  const plan = {
    prompts: ['  Keep  ', 'Review', 'Retry', 'End'],
    index: 1,
    review: true,
    auto: false,
    access: { mode: 'all' as const, ids: ['school'] },
    revisions: new Map([['school', 'saved']]),
    active: 'school',
    context: 'local',
  };
  expect(() => reviseSteps(plan, ['Skip review'])).toThrow();
  const ready = afterStep(plan, 'Review', 'manual', false);
  const revised = reviseSteps(ready, ['  End ', 'Updated retry', 'Last']);
  expect(revised).toEqual({
    ...ready,
    prompts: ['  Keep  ', 'Review', 'End', 'Updated retry', 'Last'],
    index: 2,
    manual: [1],
    auto: false,
  });
  expect(revised.access).toBe(plan.access);
  expect(revised.revisions).toBe(plan.revisions);
  expect(plan.prompts).toEqual(['  Keep  ', 'Review', 'Retry', 'End']);
  for (const remaining of [
    [],
    ['keep'],
    [' review  '],
    ['Move c2'],
    ['x', 'X'],
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  ])
    expect(() => reviseSteps(ready, remaining)).toThrow();
  expect(() => reviseSteps({ ...ready, auto: true }, ['Replace'])).toThrow();
  expect(() => reviseSteps({ ...ready, index: 4 }, ['Repeat'])).toThrow();
});
it('advances on committed steps only and pauses on failure or review without replaying prior prompts', () => {
  const ready = {
    prompts: ['A', 'B', 'C'],
    index: 0,
    review: false,
    auto: false,
  };
  const next = afterStep(ready, 'A', 'ok', true);
  expect(next).toMatchObject({ index: 1, auto: true });
  const failed = afterStep(next, 'B', 'retry', true);
  expect(failed).toMatchObject({ index: 1, auto: false });
  const review = afterStep(failed, 'corrected', 'review', true);
  expect(review).toMatchObject({ index: 1, auto: false, review: true });
  const resumed = afterStep(review, 'corrected', 'ok', false);
  expect(resumed.prompts).toEqual(['A', 'corrected', 'C']);
  expect(afterStep(resumed, 'C', 'ok', true)).toMatchObject({
    index: 3,
    auto: false,
  });
});
