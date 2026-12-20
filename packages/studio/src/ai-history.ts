import type { ChatFile } from './ai-files';
import type { Profile, Turn } from './ai-context';

export const validId = (id: string) =>
  !/^sk-/i.test(id) && /^[a-zA-Z0-9._:/-]{1,160}$/.test(id);

export const byteSize = (text: string) => new TextEncoder().encode(text).length;
export const enabledModels = (profile: Profile) =>
  profile.models?.length ? profile.models : [profile.model];
export function windowFor(profile: Profile, model: string) {
  const size = profile.modelWindows?.[model];
  return typeof size === 'number' ? size : profile.contextWindow;
}

type Content = {
  request: string;
  format: string;
  workspace?: string;
  diagram?: string;
  files?: ChatFile[];
};

// Same budget as the native request boundary. Count UTF-8 bytes conservatively
// instead of treating a specific provider's tokenizer as universal. This
// estimate never enters the usage display, which uses reported tokens only.
export function recentTurns<
  T extends Pick<Turn, 'prompt' | 'answer' | 'outsideHistory'>,
>(profile: Profile, turns: T[], content: Content): T[] {
  if (
    profile.autoHistory &&
    content.files?.some((file) => file.mime !== 'text/plain')
  )
    return [];
  const capacity = windowFor(profile, profile.model);
  let budget = profile.autoHistory
    ? (capacity ?? 0) -
      profile.maxTokens -
      3072 -
      byteSize(JSON.stringify(content))
    : Infinity;
  let bytesLeft = 256 * 1024;
  const limit = Math.min(50, profile.historyLimit ?? 4);
  let first = turns.length;
  while (first > 0 && turns.length - first < limit) {
    const turn = turns[first - 1]!;
    if (turn.outsideHistory) break;
    const size = byteSize(turn.prompt) + byteSize(turn.answer);
    if (size > bytesLeft || size + 32 > budget) break;
    bytesLeft -= size;
    budget -= size + 32;
    first--;
  }
  return turns.slice(first);
}
