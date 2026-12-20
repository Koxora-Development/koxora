import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import { native } from './native-core';
import './ai.css';

import {
  type Conversation,
  emptyConversation,
  providers,
  context,
  useAi,
  aiError,
  names,
  type Provider,
  type Profile,
  type Change,
  type Settings,
} from './ai-context';
export function AiProvider({ children }: { children: ReactNode }) {
  const [conversation, setConversation] =
    useState<Conversation>(emptyConversation);
  const revision = conversation.revision;
  // A reply from a previous profile must never enter a new conversation.
  function update(next: React.SetStateAction<Conversation>) {
    setConversation((old) =>
      old.revision === revision
        ? typeof next === 'function'
          ? next(old)
          : next
        : old,
    );
  }
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    if (!native) return;
    let current = true;
    // Metadata only. Loading a project must never read credentials or contact providers.
    void native
      .invoke<Settings>('ai_settings', { change: null })
      .then((value) => {
        if (current && Array.isArray(value?.profiles)) setSettings(value);
      })
      .catch((error) => {
        if (current && error === 'settings')
          setSettings({ damaged: true, active: null, profiles: [] });
        /* Unsupported desktop shells have no chat settings. */
      });
    return () => {
      current = false;
    };
  }, []);
  const active = settings?.profiles.find((p) => p.provider === settings.active);
  async function change(next: Change) {
    if (!native) throw new Error();
    const result = await native.invoke<Settings>('ai_settings', {
      change: next,
    });
    setConversation((old) => ({
      ...emptyConversation,
      revision: old.revision + 1,
    }));
    setSettings(result);
  }
  return (
    <context.Provider
      value={
        settings
          ? { settings, active, change, revision, conversation, update }
          : null
      }
    >
      {children}
    </context.Provider>
  );
}

export function AiSettings({
  locale,
  onBusy,
}: {
  locale: string;
  onBusy: (busy: boolean) => void;
}) {
  const ai = useAi()!;
  const t = (key: MessageKey) => translate(locale, key);
  const [provider, setProvider] = useState<Provider>(
    ai.settings.active ?? 'ollama',
  );
  const profile = ai.settings.profiles.find(
    (item) => item.provider === provider,
  );
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [forget, setForget] = useState(false);
  const model = useRef<HTMLInputElement>(null),
    origin = useRef<HTMLInputElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  async function change(action: Change['action']) {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    onBusy(true);
    setError(null);
    const key = secret.current?.value.trim() || null;
    if (secret.current) secret.current.value = '';
    try {
      if (action === 'activate') {
        const config: Profile = {
          provider,
          model: model.current!.value.trim(),
          origin: origin.current?.value.trim().replace(/\/$/, '') ?? '',
        };
        await ai.change({ action, profile: config, key });
      } else if (action === 'forget') await ai.change({ action, provider });
      else await ai.change({ action });
      setForget(false);
    } catch (e) {
      setError(aiError(e));
    } finally {
      setSaving(false);
      onBusy(false);
      locked.current = false;
    }
  }
  if (ai.settings.damaged)
    return (
      <section className="ai-settings">
        <p role="alert">{t('ai.repair')}</p>
        <button
          className="button"
          disabled={saving}
          onClick={() => void change('disable')}
        >
          {t('ai.disable')}
        </button>
        {error && <p role="alert">{t(error)}</p>}
      </section>
    );
  return (
    <section className="ai-settings" aria-label={t('office.settings.ai')}>
      <div className="ai-state">
        <strong role="status">
          {ai.active
            ? names[ai.active.provider] + ' · ' + ai.active.model
            : t('ai.off')}
        </strong>
        {ai.active && (
          <button
            className="button"
            disabled={saving}
            onClick={() => void change('disable')}
          >
            {t('ai.disable')}
          </button>
        )}
      </div>
      <label>
        {t('ai.provider')}
        <select
          value={provider}
          disabled={saving}
          onChange={(event) => {
            setProvider(event.target.value as Provider);
            setError(null);
            setForget(false);
          }}
        >
          {providers.map((item) => (
            <option key={item} value={item}>
              {names[item]}
            </option>
          ))}
        </select>
      </label>
      <div
        className="ai-profile"
        key={provider + (profile?.model ?? '') + profile?.origin}
      >
        <label>
          {t('ai.model')}
          <input
            ref={model}
            dir="ltr"
            spellCheck={false}
            autoComplete="off"
            disabled={saving}
            maxLength={160}
            defaultValue={profile?.model ?? ''}
          />
        </label>
        {provider === 'ollama' ? (
          <label>
            {t('ai.origin')}
            <input
              ref={origin}
              dir="ltr"
              spellCheck={false}
              autoComplete="off"
              disabled={saving}
              maxLength={300}
              defaultValue={profile?.origin ?? 'http://127.0.0.1:11434'}
            />
          </label>
        ) : (
          <label>
            {t('ai.key')}
            <input
              ref={secret}
              type="password"
              dir="ltr"
              spellCheck={false}
              maxLength={1024}
              autoComplete="new-password"
              disabled={saving}
              placeholder={profile ? t('ai.saved') : undefined}
            />
          </label>
        )}
      </div>
      <p>{t(provider === 'ollama' ? 'ai.ollama' : 'ai.cloud')}</p>
      <div className="ai-actions">
        {(profile || provider !== 'ollama') && (
          <button
            className="button"
            type="button"
            disabled={saving}
            onClick={() => setForget(!forget)}
          >
            {t(forget ? 'project.cancel' : 'ai.forget')}
          </button>
        )}
        {forget ? (
          <button
            className="button"
            disabled={saving}
            onClick={() => void change('forget')}
          >
            {t('ai.confirm')}
          </button>
        ) : (
          <button
            className="button primary"
            disabled={saving}
            onClick={() => void change('activate')}
          >
            <Icon name="check" />
            {t('ai.enable')}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="source-feedback">
          {t(error)}
        </p>
      )}
    </section>
  );
}
