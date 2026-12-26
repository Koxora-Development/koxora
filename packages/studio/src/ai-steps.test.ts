import { expect, it } from 'vitest';
import { listedSteps, proposedSteps, afterStep } from './ai-steps';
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
