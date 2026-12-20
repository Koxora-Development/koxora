import { createContext, useContext, type SetStateAction } from 'react';
import type { Project } from '@koxora/project';
import type { AssistantPlan } from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
export type Reply = {
  text: string;
  usage: { input: number; output: number; reasoning: number | null } | null;
  summary: string | null;
};
export type Turn = Pick<Reply, 'usage' | 'summary'> & {
  id: string;
  prompt: string;
  answer: string;
  plans?: AssistantPlan[];
  project?: Project;
  result?: MessageKey;
  title?: string;
  owner: string;
  capacity: number | null;
  outsideHistory?: boolean;
  structured?: boolean;
  invalid?: boolean;
  tool?: string;
};

export type Conversation = {
  revision: number;
  draft: string;
  turns: Turn[];
  waiting: boolean;
  pending?: { text: string; started: number };
  withoutHistory?: boolean;
  error: MessageKey | null;
};
export const emptyConversation: Conversation = {
  revision: 0,
  draft: '',
  turns: [],
  waiting: false,
  error: null,
};
export const providers = [
  'openai',
  'anthropic',
  'ollama',
  'compatible',
] as const;
export type Provider = (typeof providers)[number];
const names = {
  openai: 'OpenAI',
  anthropic: 'Anthropic · Claude',
  ollama: 'Ollama',
};
export const providerName = (locale: string, provider: Provider) =>
  provider === 'compatible'
    ? translate(locale, 'ai.compatible')
    : names[provider];
export const destination = (provider: Provider, origin: string) =>
  provider === 'openai'
    ? 'https://api.openai.com'
    : provider === 'anthropic'
      ? 'https://api.anthropic.com'
      : origin;
export type Profile = {
  provider: Provider;
  model: string;
  models?: string[];
  modelWindows?: Record<string, number>;
  manualWindows?: string[];
  historyLimit?: number;
  autoHistory?: boolean;
  origin: string;
  authenticated: boolean;
  includeHistory: boolean;
  maxTokens: number;
  contextWindow: number | null;
  showUsage: boolean;
  reasoningOff: boolean;
};
export type Settings = {
  damaged?: boolean;
  active: Provider | null;
  profiles: Profile[];
  recovered?: Provider[];
};
export type Change =
  | { action: 'activate'; profile: Profile; key: string | null }
  | { action: 'select'; profile: Profile; model: string }
  | { action: 'disable' }
  | { action: 'forget'; provider: Provider };
export const context = createContext<{
  revision: number;
  conversation: Conversation;
  update: (next: SetStateAction<Conversation>) => void;
  settings: Settings;
  switching: boolean;
  active?: Profile;
  change: (next: Change) => Promise<void>;
} | null>(null);

export function useAi() {
  return useContext(context);
}
export function aiError(value: unknown): MessageKey {
  switch (value) {
    case 'keyring':
      return 'ai.keyringError';
    case 'invalid':
      return 'ai.invalid';
    case 'disabled':
      return 'ai.disabled';
    case 'destination':
      return 'ai.destination';
    case 'reasoning':
      return 'ai.unsupportedReasoning';
    case 'auth':
      return 'ai.auth';
    case 'limit':
      return 'ai.limit';
    case 'settings':
      return 'ai.saveError';
    default:
      return 'ai.failed';
  }
}
