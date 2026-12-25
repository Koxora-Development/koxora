import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import { native } from './native-core';
import { aiRequest, preventRepeatedRequest } from './ai-request';
import { enabledModels, validId, windowFor } from './ai-history';
import { AiModels, type ModelOption } from './ai-models';
import './ai.css';
import './ai-settings.css';

import {
  type Conversation,
  emptyConversation,
  providers,
  context,
  useAi,
  aiError,
  feedbackText,
  type AiFeedback,
  providerName,
  destination,
  type Provider,
  type Profile,
  type ModelFeatures,
  type Change,
  type Settings,
} from './ai-context';
const endpointKey = (profile: Profile) =>
  JSON.stringify([profile.provider, profile.origin]);
export function AiProvider({ children }: { children: ReactNode }) {
  const [conversation, setConversation] =
    useState<Conversation>(emptyConversation);
  const revision = conversation.revision;
  const sessions = useRef(new Map<string, Conversation>());
  const [switching, setSwitching] = useState(false);
  const changing = useRef(false);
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
    if (changing.current || (next.action === 'select' && conversation.waiting))
      throw new Error();
    changing.current = true;
    setSwitching(true);
    try {
      const result = await native.invoke<Settings>('ai_settings', {
        change: next,
      });
      if (next.action === 'select' && active) {
        if (endpointKey(next.profile) !== endpointKey(active)) {
          // A different endpoint must never inherit the draft or history.
          sessions.current.set(endpointKey(active), {
            ...conversation,
            access: undefined,
          });
          const restored =
            sessions.current.get(endpointKey(next.profile)) ??
            emptyConversation;
          sessions.current.delete(endpointKey(next.profile));
          setConversation({ ...restored, revision: revision + 1 });
        } else {
          setConversation((old) => ({
            ...old,
            access: undefined,
            error: null,
          }));
        }
      } else {
        conversation.pending?.stop();
        sessions.current.clear();
        setConversation((old) => ({
          ...emptyConversation,
          revision: old.revision + 1,
        }));
      }
      setSettings(result);
    } finally {
      changing.current = false;
      setSwitching(false);
    }
  }
  return (
    <context.Provider
      value={
        settings
          ? {
              settings,
              active,
              change,
              revision,
              conversation,
              update,
              switching,
            }
          : null
      }
    >
      {children}
    </context.Provider>
  );
}

const sections = ['responses', 'modelList', 'privacy'] as const;
type Section = (typeof sections)[number];

type WindowEntry = { size: number | null; manual: boolean };
function profileWindows(profile?: Profile) {
  const values = new Map<string, WindowEntry>();
  if (profile) {
    for (const id of enabledModels(profile)) {
      // The original single-model settings only supported manual capacities.
      const manual =
        profile.manualWindows?.includes(id) || profile.contextWindow != null;
      values.set(id, { size: windowFor(profile, id), manual });
    }
  }
  return values;
}
export function AiSettings({
  locale,
  footer,
  closeAction,
  onBusy,
}: {
  locale: string;
  footer: HTMLDivElement | null;
  closeAction: ReactNode;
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
  const tabId = useId();
  const [section, setSection] = useState<Section>('responses');
  const panel = (id: Section) => ({
    id: tabId + '-' + id,
    role: 'tabpanel',
    'aria-labelledby': tabId + '-' + id + '-tab',
    hidden: id !== section,
  });
  const [error, setError] = useState<AiFeedback | null>(null);
  const [saving, setSaving] = useState(false);
  const [forget, setForget] = useState(false);
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [enabled, setEnabled] = useState<string[]>(
    profile ? enabledModels(profile) : [],
  );
  const [features, setFeatures] = useState(
    () => new Map(Object.entries(profile?.modelFeatures ?? {})),
  );
  const [windows, setWindows] = useState(() => profileWindows(profile));
  const [filtering, setFiltering] = useState(false);
  const [automatic, setAutomatic] = useState(profile?.autoHistory ?? false);
  const historyLimit = useRef<HTMLInputElement>(null);
  const [serverVersion, setServerVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const custom = provider === 'ollama' || provider === 'compatible';
  const [editedServer, setEditedServer] = useState<string | null>(null);
  const address =
    editedServer ??
    profile?.origin ??
    (provider === 'ollama'
      ? 'http://127.0.0.1:11434'
      : 'http://127.0.0.1:1234');
  const openRouter =
    provider === 'compatible' &&
    /^https:\/\/openrouter\.ai(?::\d+)?(?:\/|$)/i.test(address);
  const keyed =
    !!profile &&
    (!custom || (profile.authenticated && address === profile.origin));
  const timeout = useRef<HTMLInputElement>(null);
  const tokens = useRef<HTMLInputElement>(null);
  const includeHistory = useRef<HTMLInputElement>(null);
  const windowSize = useRef<HTMLInputElement>(null);
  const usage = useRef<HTMLInputElement>(null);
  const reasoning = useRef<HTMLSelectElement>(null);
  const [testing, setTesting] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const [stopped, setStopped] = useState(false);
  const [passed, setPassed] = useState(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error || passed) feedback.current?.scrollIntoView({ block: 'nearest' });
  }, [error, passed]);
  const [choice, setChoice] = useState(profile?.model ?? '');
  const [manual, setManual] = useState(profile?.model ?? '');
  const model = choice || manual.trim();
  const detected = features.get(model);
  const tags = [
    detected?.tools && t('ai.nativeTools'),
    detected?.streaming && t('ai.streaming'),
    detected?.images && t('ai.imageInput'),
    detected?.reasoning && t('ai.reasoning'),
  ].filter(Boolean);
  const selected = [
    ...new Set([...enabled, ...(validId(model) ? [model] : [])]),
  ];
  const options = [
    ...new Set([
      ...(models?.map((entry) => entry.id) ?? []),
      ...enabled,
      ...(choice ? [choice] : []),
    ]),
  ];
  const size = windows.get(model)?.size ?? null;
  const origin = useRef<HTMLInputElement>(null);
  const server = () => {
    const value = origin.current?.value.trim() ?? '';
    // Leave malformed paths intact for native validation.
    return value.endsWith('//') ? value : value.replace(/\/$/, '');
  };
  const busy = saving || loading || testing || filtering || ai.switching;
  function resetResult() {
    setStopped(false);
    setPassed(false);
    setError(null);
  }
  function setProfile(saved?: Profile) {
    setEditedServer(null);
    setChoice(saved?.model ?? '');
    setManual(saved?.model ?? '');
    setEnabled(saved ? enabledModels(saved) : []);
    setWindows(profileWindows(saved));
    setFeatures(new Map(Object.entries(saved?.modelFeatures ?? {})));
    setAutomatic(saved?.autoHistory ?? false);
    setModels(null);
    resetResult();
    setForget(false);
  }
  function resetModels() {
    setFeatures(new Map());
    resetResult();
    setModels(null);
    setManual(model);
    setChoice('');
  }
  async function query(test: boolean) {
    if (!native || locked.current) return;
    locked.current = true;
    setLoading(!test);
    setTesting(test);
    onBusy(true);
    resetResult();
    try {
      const connection = {
        provider,
        origin: server(),
        key: secret.current?.value.trim() || null,
      };
      if (test) {
        const operation = aiRequest<ModelFeatures | null>(native, 'ai_test', {
          ...connection,
          model,
          reasoningOff:
            reasoning.current?.value === 'off' && detected?.reasoning !== false,
        });
        stop.current = operation.stop;
        const info = await operation.result;
        if (info) setFeatures((old) => new Map(old).set(model, info));
        setPassed(true);
      } else {
        const operation = aiRequest<(ModelOption | string)[]>(
          native,
          'ai_models',
          { ...connection, details: true },
        );
        stop.current = operation.stop;
        const result = await operation.result;
        const list = result.map((entry) =>
          typeof entry === 'string'
            ? { id: entry, contextWindow: null }
            : entry,
        );
        setModels(list);
        setFeatures((old) => {
          const next = new Map<string, ModelFeatures>();
          for (const entry of list) {
            // Ollama advertises capabilities in /api/show during a test,
            // not in the regular list of installed tags.
            const flags =
              entry.features ??
              (provider === 'ollama' ? old.get(entry.id) : undefined);
            if (flags) next.set(entry.id, flags);
          }
          return next;
        });
        setWindows((old) => {
          // A fresh list replaces reported capacities, including missing ones.
          // An explicit override or an intentionally empty field takes precedence.
          const next = new Map([...old].filter(([, entry]) => entry.manual));
          for (const item of list)
            if (item.contextWindow && !next.has(item.id))
              next.set(item.id, { size: item.contextWindow, manual: false });
          return next;
        });
        setChoice(
          list.some((entry) => entry.id === model) || enabled.includes(model)
            ? model
            : '',
        );
        setManual(model);
      }
    } catch (e) {
      if (e === 'cancelled') setStopped(true);
      else setError(aiError(e));
    } finally {
      stop.current = null;
      setLoading(false);
      setTesting(false);
      onBusy(false);
      locked.current = false;
    }
  }
  const secret = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  async function change(action: Exclude<Change['action'], 'select'>) {
    if (locked.current) return;
    if (action === 'activate') {
      if (!validId(model)) {
        setError('ai.modelRequired');
        return;
      }
      if (selected.length > 256) {
        setSection('modelList');
        setError('ai.modelRange');
        return;
      }
      if (
        !historyLimit.current?.value ||
        !historyLimit.current.checkValidity()
      ) {
        setSection('responses');
        setError('ai.historyRange');
        return;
      }
      if (!timeout.current?.value || !timeout.current.checkValidity()) {
        setSection('responses');
        setError('ai.timeoutRange');
        return;
      }
      if (!tokens.current?.value || !tokens.current.checkValidity()) {
        setSection('responses');
        setError('ai.tokenRange');
        return;
      }
      if (
        !windowSize.current?.checkValidity() ||
        selected.some((id) => {
          const count = windows.get(id)?.size;
          return (
            count != null &&
            (!Number.isInteger(count) || count <= 0 || count > 4294967295)
          );
        })
      ) {
        setSection('responses');
        setError('ai.invalidWindow');
        return;
      }
    }
    locked.current = true;
    setSaving(true);
    onBusy(true);
    resetResult();
    const key = secret.current?.value.trim() || null;
    try {
      if (action === 'activate') {
        const config: Profile = {
          provider,
          model,
          origin: server(),
          maxTokens: tokens.current!.valueAsNumber,
          timeoutMinutes: timeout.current!.valueAsNumber,
          authenticated: !!key || keyed,
          includeHistory: includeHistory.current!.checked,
          models: selected,
          modelFeatures: Object.fromEntries(
            [...features].filter(([id]) => selected.includes(id)),
          ),
          manualWindows: selected.filter((id) => windows.get(id)?.manual),
          modelWindows: Object.fromEntries(
            selected.flatMap((id) => {
              const count = windows.get(id)?.size;
              return count ? [[id, count]] : [];
            }),
          ),
          contextWindow: null,
          historyLimit: historyLimit.current!.valueAsNumber,
          autoHistory: automatic,
          showUsage: usage.current!.checked,
          reasoningOff: reasoning.current?.value === 'off',
        };
        await ai.change({ action, profile: config, key });
      } else if (action === 'forget') await ai.change({ action, provider });
      else await ai.change({ action });
      if (secret.current) secret.current.value = '';
      setForget(false);
      // Disabling does not change the selected model. Keep its option in the list.
      if (action !== 'disable') setModels(null);
      else if (key) resetModels();
      if (action === 'forget') setProfile();
      if (action === 'activate') {
        setEditedServer(null);
        setChoice(model);
        setManual(model);
        setEnabled(selected);
      }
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
          disabled={busy}
          onClick={() => void change('disable')}
        >
          {t('ai.disable')}
        </button>
        {error && <p role="alert">{feedbackText(locale, error)}</p>}
        {footer && createPortal(closeAction, footer)}
      </section>
    );
  return (
    <section className="ai-settings" aria-label={t('office.settings.ai')}>
      <div className="ai-heading">
        <h3>{t('ai.connections')}</h3>
        <div className="ai-state" data-active={!!ai.active}>
          <strong role="status">
            {ai.active
              ? providerName(locale, ai.active.provider) +
                ' · ' +
                ai.active.model
              : t('ai.off')}
          </strong>
          {ai.active && (
            <button
              className="button"
              disabled={busy}
              onClick={() => void change('disable')}
            >
              {t('ai.disable')}
            </button>
          )}
        </div>
      </div>
      <div className="ai-providers" role="group" aria-label={t('ai.provider')}>
        {providers.map((id) => {
          const saved = ai.settings.profiles.find(
            (item) => item.provider === id,
          );
          const title = providerName(locale, id);
          return (
            <button
              type="button"
              key={id}
              disabled={busy}
              aria-label={title}
              title={saved?.model ?? t('ai.notSet')}
              aria-description={saved?.model ?? t('ai.notSet')}
              aria-pressed={id === provider}
              onClick={() => {
                if (id === provider) return;
                setProvider(id);
                setProfile(saved);
              }}
            >
              {title}
              {saved && <Icon name="check" />}
            </button>
          );
        })}
      </div>
      <div className="ai-profile" key={JSON.stringify([provider, profile])}>
        <label>
          {t(provider === 'ollama' ? 'ai.origin' : 'ai.server')}
          <input
            ref={custom ? origin : null}
            aria-description={
              provider === 'compatible' ? t('ai.compatibleHint') : undefined
            }
            title={
              provider === 'compatible' ? t('ai.compatibleHint') : undefined
            }
            type="url"
            dir="ltr"
            spellCheck={false}
            autoComplete="off"
            disabled={busy}
            readOnly={!custom}
            maxLength={300}
            onChange={() => {
              const next = server();
              if (next === address) return;
              // An unsaved credential belongs only to the server it was entered for.
              if (secret.current) secret.current.value = '';
              setEditedServer(next);
              resetModels();
              setEnabled([]);
              setWindows(new Map());
              setServerVersion((n) => n + 1);
            }}
            defaultValue={destination(provider, address)}
          />
        </label>
        <label>
          {t(custom && !openRouter ? 'ai.optionalKey' : 'ai.key')}
          <input
            ref={secret}
            type="password"
            dir="ltr"
            spellCheck={false}
            maxLength={1024}
            autoComplete="new-password"
            disabled={busy}
            onChange={resetModels}
            placeholder={keyed ? t('ai.saved') : undefined}
          />
        </label>
        <div className="ai-model" data-custom={!choice}>
          <label>
            {t('ai.pickModel')}
            <select
              value={choice}
              disabled={busy}
              onChange={(e) => {
                setChoice(e.currentTarget.value);
                resetResult();
              }}
            >
              {options.map((item) => (
                <option key={item} value={item} dir="ltr">
                  {item}
                </option>
              ))}
              <option value="">{t('ai.customModel')}</option>
            </select>
          </label>

          {!choice && (
            <label className="ai-manual">
              {t('ai.model')}
              <input
                dir="ltr"
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
                maxLength={160}
                value={manual}
                onChange={(event) => {
                  setManual(event.target.value);
                  resetResult();
                }}
              />
            </label>
          )}
          <button
            type="button"
            className="button"
            disabled={busy && !loading}
            onKeyDown={preventRepeatedRequest}
            onClick={(event) => {
              if (event.detail > 1) return;
              if (loading) stop.current?.();
              else void query(false);
            }}
          >
            {!loading && <Icon name="refresh" />}
            {t(loading ? 'ai.stop' : 'ai.models')}
          </button>
          <p className="ai-probe-hint" id="ai-probe-hint">
            {t(provider === 'ollama' ? 'ai.ollamaTestHint' : 'ai.testHint')}
          </p>
          <button
            type="button"
            className="button ai-probe"
            aria-describedby={testing ? undefined : 'ai-probe-hint'}
            disabled={!testing && (busy || !model)}
            onKeyDown={preventRepeatedRequest}
            onClick={(event) => {
              if (event.detail > 1) return;
              if (testing) stop.current?.();
              else void query(true);
            }}
          >
            {t(testing ? 'ai.stop' : 'ai.test')}
          </button>
        </div>
        {tags.length > 0 && (
          <small className="ai-features">{tags.join(' · ')}</small>
        )}
        {models?.length === 0 && <p role="status">{t('ai.emptyModels')}</p>}
        {stopped && <p role="status">{t('ai.stopped')}</p>}
        {passed && (
          <p className="ai-success" role="status" ref={feedback}>
            <Icon name="check" />
            {t('ai.testOk')}
          </p>
        )}
        {error && (
          <p role="alert" className="source-feedback" ref={feedback}>
            {feedbackText(locale, error)}
          </p>
        )}
        <div
          className="ai-tabs"
          role="tablist"
          aria-label={t('office.settings.ai')}
        >
          {sections.map((id, index) => (
            <button
              type="button"
              role="tab"
              key={id}
              id={tabId + '-' + id + '-tab'}
              aria-controls={tabId + '-' + id}
              aria-selected={section === id}
              tabIndex={section === id ? 0 : -1}
              onClick={() => setSection(id)}
              onKeyDown={(event) => {
                if (
                  !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const offset = event.key === 'ArrowRight' ? 1 : -1;
                const target =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? sections.length - 1
                      : (index + offset + sections.length) % sections.length;
                setSection(sections[target]);
                document
                  .getElementById(tabId + '-' + sections[target] + '-tab')
                  ?.focus();
              }}
            >
              <Icon
                name={
                  id === 'responses'
                    ? 'settings'
                    : id === 'privacy'
                      ? 'shield'
                      : 'layers'
                }
              />
              {t(`ai.${id}`)}
              {id === 'modelList' && <span>{selected.length}</span>}
            </button>
          ))}
        </div>
        <div {...panel('responses')} className="ai-replies">
          <div className="ai-generation">
            <label>
              {t('ai.reasoning')}
              <select
                ref={reasoning}
                defaultValue={profile?.reasoningOff ? 'off' : 'default'}
                disabled={busy}
                onChange={resetResult}
              >
                <option value="default">{t('ai.standard')}</option>
                <option value="off">{t('ai.reasoningOff')}</option>
              </select>
            </label>
            <label>
              {t('ai.tokens')}
              <input
                ref={tokens}
                type="number"
                dir="ltr"
                disabled={busy}
                min={128}
                max={32768}
                step={1}
                defaultValue={profile?.maxTokens ?? 4096}
              />
            </label>
            <label>
              {t('ai.window')}
              <input
                ref={windowSize}
                placeholder={t('ai.windowPlaceholder')}
                type="number"
                dir="ltr"
                min={1}
                max={4294967295}
                step={1}
                key={model}
                disabled={busy || !model}
                value={size ?? ''}
                onChange={(event) => {
                  const next = event.currentTarget.value
                    ? event.currentTarget.valueAsNumber
                    : null;
                  setWindows((old) =>
                    new Map(old).set(model, { size: next, manual: true }),
                  );
                }}
              />
            </label>
          </div>
          <div className="ai-generation">
            <label>
              {t('ai.timeoutMinutes')}
              <input
                ref={timeout}
                type="number"
                dir="ltr"
                disabled={busy}
                min={1}
                max={60}
                step={1}
                defaultValue={profile?.timeoutMinutes ?? 10}
                onChange={resetResult}
              />
            </label>
            <label>
              {t('ai.historyMode')}
              <select
                disabled={busy}
                value={automatic ? 'auto' : 'fixed'}
                onChange={(e) => setAutomatic(e.target.value === 'auto')}
              >
                <option value="fixed">{t('ai.fixed')}</option>
                <option value="auto">{t('ai.automatic')}</option>
              </select>
            </label>
            <label>
              {t('ai.historyLimit')}
              <input
                ref={historyLimit}
                type="number"
                dir="ltr"
                disabled={busy}
                min={1}
                max={50}
                step={1}
                defaultValue={profile?.historyLimit ?? 4}
              />
            </label>
          </div>
          {automatic && (
            <p role="status">{t(size ? 'ai.autoHint' : 'ai.noWindow')}</p>
          )}
          <div className="ai-switches">
            <label className="ai-memory">
              <input
                type="checkbox"
                ref={usage}
                disabled={busy}
                defaultChecked={profile?.showUsage ?? false}
              />
              {t('ai.showUsage')}
            </label>
            <label className="ai-memory">
              <input
                ref={includeHistory}
                type="checkbox"
                disabled={busy}
                defaultChecked={profile?.includeHistory ?? false}
              />
              {t('ai.memory')}
            </label>
          </div>
        </div>
        <div {...panel('modelList')} className="ai-model-list">
          <AiModels
            key={serverVersion}
            locale={locale}
            selected={selected}
            loaded={models}
            model={model}
            busy={busy}
            onBusy={(value) => {
              setFiltering(value);
              onBusy(value);
            }}
            onChange={(ids) => {
              setEnabled(ids);
              if (!validId(model) && ids.length) {
                setChoice(ids[0]!);
                setManual(ids[0]!);
                resetResult();
              }
            }}
          />
        </div>
        <div {...panel('privacy')} className="ai-notes" tabIndex={0}>
          {provider === 'compatible' && <p>{t('ai.compatibleHint')}</p>}
          <p>{t(custom ? 'ai.ollama' : 'ai.cloud')}</p>
          <p>{t('ai.lookupHint')}</p>
        </div>
      </div>
      {footer &&
        createPortal(
          <>
            {(profile || ai.settings.recovered?.includes(provider)) && (
              <button
                className="button ai-remove"
                type="button"
                title={t(forget ? 'project.cancel' : 'ai.forget')}
                aria-label={t(forget ? 'project.cancel' : 'ai.forget')}
                disabled={busy}
                onClick={() => setForget(!forget)}
              >
                {!forget && <Icon name="trash" />}
                <span>{t(forget ? 'project.cancel' : 'ai.forget')}</span>
              </button>
            )}
            {closeAction}
            {forget ? (
              <button
                className="button"
                disabled={busy}
                onClick={() => void change('forget')}
              >
                {t('ai.confirm')}
              </button>
            ) : (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => void change('activate')}
              >
                <Icon name="check" />
                {t('ai.enable')}
              </button>
            )}
          </>,
          footer,
        )}
    </section>
  );
}
