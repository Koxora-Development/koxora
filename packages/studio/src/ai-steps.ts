import { DEFAULT_LIMITS, parseJson } from '@koxora/project';
import type { Reply } from './ai-context';
import type { ProjectAccess } from './ai-project-scope';
import { byteSize } from './ai-history';

export type StepSequence = {
  context?: string;
  prompts: string[];
  index: number;
  access?: ProjectAccess;
  active?: string;
  auto: boolean;
  review: boolean;
  manual?: number[];
  revisions?: Map<string, string>;
};

export const MAX_STEPS = 8;

// Check the entire list, including any finished steps. Report a duplicate
// on the later row so a correction never requires editing a finished step.
export function stepErrors(prompts: string[]) {
  const seen = new Set<string>();
  return prompts.map((p) => {
    if (p.length > 2048 || byteSize(p) > 2048) return 'ai.stepSize';
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(p)) return 'ai.stepLine';
    const key = p
      .trim()
      .normalize('NFKC')
      .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
      .toUpperCase();
    if (!key) return 'ai.stepLine';
    // The provider's aliases are rebuilt for each request. An inserted
    // page can silently retarget a later instruction.
    if (/\b[PNC]\d+\b/u.test(key.replaceAll('_', ' '))) return 'ai.stepAlias';
    if (seen.has(key)) return 'ai.stepDuplicate';
    seen.add(key);
    return undefined;
  });
}

export function validateSteps(prompts: unknown): string[] {
  if (
    !Array.isArray(prompts) ||
    prompts.length < 2 ||
    prompts.length > MAX_STEPS ||
    !prompts.every((p) => typeof p === 'string') ||
    stepErrors(prompts).some(Boolean)
  )
    throw 'invalid';
  return prompts.map((p: string) => p.trim());
}

export function reviseSteps(
  plan: StepSequence,
  remaining: string[],
): StepSequence {
  if (
    plan.review ||
    plan.auto ||
    plan.index >= plan.prompts.length ||
    !remaining.length
  )
    throw 'invalid';
  const prefix = plan.prompts.slice(0, plan.index);
  const prompts = validateSteps([...prefix, ...remaining]);
  return { ...plan, prompts: [...prefix, ...prompts.slice(plan.index)] };
}
// Only split when all lines are explicit list items. Never guess where a
// quoted paragraph or source block ends. This path makes no provider request.
export function listedSteps(prompt: string) {
  const lines = prompt
    .trim()
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    lines.length < 2 ||
    !lines.every((line) => /^(?:[-*•]|\d{1,2}[.)])\s+/u.test(line))
  )
    return;
  return validateSteps(
    lines.map((line) => line.replace(/^(?:[-*•]|\d{1,2}[.)])\s+/u, '')),
  );
}
// A planning reply can only populate a local checklist. It never enters
// action parsing, history, file access or the execution loop.
export function proposedSteps(reply: Reply) {
  if (reply.interruption) throw reply.interruption;
  if (
    reply.nativeCall ||
    typeof reply.text !== 'string' ||
    byteSize(reply.text) > 20 * 1024
  )
    throw 'invalid';
  const data = parseJson(new TextEncoder().encode(reply.text), 'steps', {
    ...DEFAULT_LIMITS,
    values: 16,
    depth: 3,
    jsonBytes: 20 * 1024,
  });
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).length !== 1 ||
    !('steps' in data)
  )
    throw 'invalid';
  return validateSteps(data.steps);
}
export function afterStep(
  plan: StepSequence,
  prompt: string,
  result: 'ok' | 'retry' | 'review' | 'manual',
  auto: boolean,
) {
  const prompts = plan.prompts.map((p, i) => (i === plan.index ? prompt : p));
  const index = plan.index + (result === 'ok' || result === 'manual' ? 1 : 0);
  return {
    ...plan,
    prompts,
    index,
    manual:
      result === 'manual' ? [...(plan.manual ?? []), plan.index] : plan.manual,
    review: result === 'review',
    auto: auto && result === 'ok' && index < prompts.length,
  };
}
