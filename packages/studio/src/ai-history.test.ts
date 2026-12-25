import { describe, expect, it } from 'vitest';
import { byteSize, enabledModels, recentTurns, windowFor } from './ai-history';
import type { Profile } from './ai-context';

const profile: Profile = {
  provider: 'ollama',
  origin: 'http://127.0.0.1:11434',
  authenticated: false,
  model: 'one',
  maxTokens: 1024,
  includeHistory: false,
  showUsage: true,
  contextWindow: null,
  reasoningOff: false,
};
const turns = Array.from({ length: 50 }, (_, n) => ({
  prompt: String(n).padStart(2, '0'),
  answer: 'ö',
}));
const content = { request: 'I need a diagram.', format: 'mmd' };
const available = profile.maxTokens + 3072 + byteSize(JSON.stringify(content));
describe('chat history selection', () => {
  it('accepts existing profiles and applies a per-model override', () => {
    expect(enabledModels(profile)).toEqual(['one']);
    expect(recentTurns(profile, turns, content)).toEqual(turns.slice(-4));
    expect(
      windowFor(
        { ...profile, contextWindow: 3000, modelWindows: { one: 6000 } },
        'one',
      ),
    ).toBe(6000);
    expect(windowFor(profile, 'constructor')).toBeNull();
  });
  it('keeps only the latest complete exchanges up to the configured count', () => {
    for (const historyLimit of [1, 8, 50])
      expect(recentTurns({ ...profile, historyLimit }, turns, content)).toEqual(
        turns.slice(-historyLimit),
      );
    const oversize = { prompt: 'x', answer: 'z'.repeat(256 * 1024) };
    expect(
      recentTurns(profile, [...turns, oversize, turns[4]!], content),
    ).toEqual([turns[4]]);
  });
  it('never sends a pinned proposal that has aged out of the conversation', () => {
    const pinned = { ...turns[0]!, outsideHistory: true };
    const recent = turns.slice(1);
    expect(
      recentTurns(
        { ...profile, historyLimit: 50 },
        [pinned, ...recent],
        content,
      ),
    ).toEqual(recent);
  });
  it('charges the system, reply, UTF-8 attachment escaping and conversation framing before inclusion', () => {
    const auto = {
      ...profile,
      autoHistory: true,
      modelWindows: { one: available + 72 },
    };
    expect(recentTurns(auto, turns, content)).toEqual(turns.slice(-2));
    expect(recentTurns(auto, turns, { ...content, diagram: 'ä\n"' })).toEqual(
      turns.slice(-1),
    );
    expect(
      recentTurns(auto, turns, { ...content, workspace: 'ä'.repeat(32) }),
    ).toEqual([]);
    expect(recentTurns({ ...auto, historyLimit: 1 }, turns, content)).toEqual(
      turns.slice(-1),
    );
    expect(recentTurns({ ...auto, model: 'other' }, turns, content)).toEqual(
      [],
    );
  });
});

it('reserves the tool schema only for capable models, including the free router', () => {
  const routed: Profile = {
    ...profile,
    provider: 'compatible',
    origin: 'https://openrouter.ai/api/v1',
    model: 'openrouter/free',
    autoHistory: true,
    contextWindow: available + 72,
  };
  const textOnly = {
    ...routed,
    modelFeatures: { [routed.model]: { tools: false } },
  };
  expect(recentTurns(textOnly, turns, content)).toEqual(turns.slice(-2));
  expect(recentTurns(routed, turns, content)).toEqual([]);
  expect(
    recentTurns(
      { ...routed, contextWindow: available + 72 + 1536 },
      turns,
      content,
    ),
  ).toEqual(turns.slice(-2));
  expect(
    recentTurns({ ...routed, origin: 'https://example.org' }, turns, content),
  ).toEqual(turns.slice(-2));
});
