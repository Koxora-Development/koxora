import { createContext, useContext, type SetStateAction } from 'react';
import type { Project } from '@koxora/project';
import type { AssistantPlan } from '@koxora/editor-core';
import type { MessageKey } from '@koxora/i18n';
export type Turn = {
  id: string;
  prompt: string;
  answer: string;
  plans?: AssistantPlan[];
  project?: Project;
  result?: MessageKey;
  owner: string;
  invalid?: boolean;
  tool?: string;
};

export type Conversation = {
  revision: number;
  draft: string;
  turns: Turn[];
  waiting: boolean;
  error: MessageKey | null;
};
export const emptyConversation: Conversation = {
  revision: 0,
  draft: '',
  turns: [],
  waiting: false,
  error: null,
};
export const providers = ['openai', 'anthropic', 'ollama'] as const;
export type Provider = (typeof providers)[number];
export const names: Record<Provider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic · Claude',
  ollama: 'Ollama',
};
export type Profile = { provider: Provider; model: string; origin: string };
export type Settings = {
  damaged?: boolean;
  active: Provider | null;
  profiles: Profile[];
};
export type Change =
  | { action: 'activate'; profile: Profile; key: string | null }
  | { action: 'disable' }
  | { action: 'forget'; provider: Provider };
export const context = createContext<{
  revision: number;
  conversation: Conversation;
  update: (next: SetStateAction<Conversation>) => void;
  settings: Settings;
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
