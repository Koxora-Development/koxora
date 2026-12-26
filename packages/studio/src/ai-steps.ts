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
  revisions?: Map<string, string>;
};

export function validateSteps(prompts: unknown): string[] {
  if (
    !Array.isArray(prompts) ||
    prompts.length < 2 ||
    prompts.length > 8 ||
    !prompts.every(
      (p) =>
        typeof p === 'string' &&
        p.trim() &&
        byteSize(p) <= 2048 &&
        !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(p),
    )
  )
    throw 'invalid';
  const result = prompts.map((p) => p.trim());
  // The provider's page, node and connection aliases are rebuilt for each
  // request. An inserted page can silently retarget a later instruction.
  const keys = result.map((p) =>
    p
      .normalize('NFKC')
      .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
      .toUpperCase(),
  );
  if (
    keys.some(
      (key) => !key || /\b[PNC]\d+\b/u.test(key.replaceAll('_', ' ')),
    ) ||
    new Set(keys).size !== result.length
  )
    throw 'invalid';
  return result;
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
  result: 'ok' | 'retry' | 'review',
  auto: boolean,
) {
  const prompts = plan.prompts.map((p, i) => (i === plan.index ? prompt : p));
  const index = plan.index + (result === 'ok' ? 1 : 0);
  return {
    ...plan,
    prompts,
    index,
    review: result === 'review',
    auto: auto && result === 'ok' && index < prompts.length,
  };
}
