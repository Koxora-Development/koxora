import { createContext, useContext, type SetStateAction } from 'react';
import type { ProjectAccess } from './ai-project-scope';
import type { Project } from '@koxora/project';
import type { AssistantPlan } from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
export type ModelFeatures = {
  tools?: boolean;
  streaming?: boolean;
  reasoning?: boolean;
  images?: boolean;
};
export type Timing = { first?: number; total: number };
export type Reply = {
  nativeCall?: boolean;
  model?: string;
  text: string;
  interruption?: 'truncated' | 'reasoningLimit' | 'contextLimit' | 'incomplete';
  usage: { input: number; output: number; reasoning: number | null } | null;
  summary: string | null;
};
// Local transcript only. Never keep file payloads in the conversation.
export type SentFile = { name: string; icon: 'file' | 'picture' };
export type Turn = Pick<Reply, 'usage' | 'summary' | 'interruption'> & {
  id: string;
  model?: string;
  timing?: Timing;
  prompt: string;
  sentFiles?: SentFile[];
  answer: string;
  plans?: AssistantPlan[];
  reviewAccess?: ProjectAccess;
  reviewRequired?: boolean;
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

export type AiFeedback =
  MessageKey | { key: MessageKey; status?: number; detail?: string };
export type Conversation = {
  revision: number;
  draft: string;
  turns: Turn[];
  waiting: boolean;
  access?: ProjectAccess;
  pending?: {
    text: string;
    started: number;
    preview?: string;
    saving?: { current: number; total: number };
    sentFiles?: SentFile[];
    stop: () => void;
  };
  stopped?: boolean;
  errorTiming?: Timing;
  errorPreview?: string;
  withoutHistory?: boolean;
  error: AiFeedback | null;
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
  modelFeatures?: Record<string, ModelFeatures>;
  manualWindows?: string[];
  historyLimit?: number;
  autoHistory?: boolean;
  origin: string;
  authenticated: boolean;
  includeHistory: boolean;
  maxTokens: number;
  timeoutMinutes?: number;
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
export function feedbackText(locale: string, error: AiFeedback) {
  if (typeof error === 'string') return translate(locale, error);
  return [
    error.status ? 'HTTP ' + error.status : '',
    translate(locale, error.key),
    error.detail,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function aiError(value: unknown): AiFeedback {
  if (!value || typeof value !== 'object' || !('code' in value))
    return errorKey(value);
  const { code, status, message } = value as {
    code: unknown;
    status?: unknown;
    message?: unknown;
  };
  const key = errorKey(code);
  if (key === 'ai.failed') return key;
  return {
    key,
    status:
      typeof status === 'number' &&
      Number.isInteger(status) &&
      status >= 400 &&
      status <= 599
        ? status
        : undefined,
    detail:
      typeof message === 'string' &&
      message.length <= 640 &&
      [
        'provider',
        'reasoning',
        'limit',
        'notFound',
        'providerTimeout',
        'unavailable',
      ].includes(String(code))
        ? message
        : undefined,
  };
}
function errorKey(value: unknown): MessageKey {
  switch (value) {
    case 'connectTimeout':
    case 'providerTimeout':
    case 'streamFormat':
    case 'unavailable':
    case 'noImages':
    case 'truncated':
    case 'reasoningLimit':
    case 'contextLimit':
    case 'incomplete':
    case 'unsupportedTool':
    case 'sharePage':
      return `ai.${value}`;
    case 'refused':
      return 'ai.refused';
    case 'emptyReply':
      return 'ai.emptyReply';
    case 'cancelled':
      return 'ai.stopped';
    case 'keyRequired':
      return 'ai.keyRequired';
    case 'invalidServer':
      return 'ai.invalidServer';
    case 'network':
      return 'ai.network';
    case 'timeout':
      return 'ai.timeout';
    case 'notFound':
      return 'ai.notFound';
    case 'provider':
      return 'ai.providerError';
    case 'unsupportedFile':
      return 'ai.filesPdf';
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
