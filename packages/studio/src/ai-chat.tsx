import {
  useContext,
  useId,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import { NavigationContext } from './navigation-context';
import { AiWorkspace, AiReview } from './ai-workspace';
import {
  assistantScope,
  assistantProject,
  compileDiagram,
  diagramSource,
  assistantPlans,
  proposedActions,
  type AssistantSelection,
  type DiagramSource,
} from '@koxora/editor-core';
import {
  aiError,
  feedbackText,
  type AiFeedback,
  providerName,
  destination,
  useAi,
  type Profile,
  type Turn,
  type Reply,
} from './ai-context';
import { native } from './native-core';

import {
  type ChatFile,
  acceptedFiles,
  readChatFiles,
  fileLabel,
} from './ai-files';
import { AiFileList, ChatPrompt } from './ai-file-list';
import { byteSize, enabledModels, recentTurns, windowFor } from './ai-history';
function proposedDiagram(answer: string) {
  const text = answer.trim();
  const fenced =
    /^\x60{3}(?:mermaid|mmd|dot|graphviz|md|markdown)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}[ \t]*$/im.exec(
      text,
    );
  if (fenced) return fenced[1].replace(/\r\n?/g, '\n');
  return /^(?:classDiagram|stateDiagram-v2|erDiagram|flowchart|graph|gantt|digraph|#{1,6}\s)/.test(
    text,
  )
    ? text
    : null;
}

function Progress({ locale, started }: { locale: string; started: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [started]);
  return (
    <div className="ai-author">
      <i aria-hidden="true" />
      <span role="status">{translate(locale, 'ai.wait')}</span>
      <time>
        {new Intl.NumberFormat(locale, {
          style: 'unit',
          unit: 'second',
          unitDisplay: 'narrow',
        }).format(seconds)}
      </time>
    </div>
  );
}

function Usage({
  turn,
  locale,
  capacity,
}: {
  turn: Turn;
  locale: string;
  capacity: number | null;
}) {
  const usage = turn.usage;
  if (!usage) return null;
  const number = new Intl.NumberFormat(locale);
  const percent = capacity
    ? new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format((usage.input + usage.output) / capacity)
    : null;
  const title = translate(locale, 'ai.counts', {
    input: number.format(usage.input),
    output: number.format(usage.output),
  });
  return (
    <div className="ai-usage" title={title} aria-label={title} role="group">
      <span>↑ {number.format(usage.input)}</span>
      <span>↓ {number.format(usage.output)}</span>
      {percent && (
        <span>
          {translate(locale, 'ai.context')} {percent}
        </span>
      )}
      {!!usage.reasoning && (
        <span>
          {translate(locale, 'ai.reasoning')} {number.format(usage.reasoning)}
        </span>
      )}
    </div>
  );
}

export function AiChat({
  locale,
  profile,
  host,
  source,
  onReview,
}: {
  locale: string;
  profile: Profile;
  host: HTMLElement | null;
  source: DiagramSource;
  onReview?: (text: string) => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const navigation = useContext(NavigationContext);
  const create = navigation?.assistant?.create;
  const tools = navigation?.assistant?.tools ?? [];
  const [selection, setSelection] = useState<AssistantSelection[]>([]);
  const [generation, setGeneration] = useState(0);
  const scope = useMemo(() => {
    if (!selection.length) return null;
    try {
      return assistantScope(selection);
    } catch {
      return false;
    }
  }, [selection]);
  const {
    conversation: {
      draft: prompt,
      turns,
      pending,
      waiting,
      error,
      withoutHistory,
    },
    update,
    settings,
    change,
    switching,
  } = useAi()!;
  const owner = useId();
  const [attach, setAttach] = useState<DiagramSource | null>(null);
  // Positive consent for an extra attachment is page-local. A refusal travels
  // with the unsent draft, including after a failed request or page switch.
  const [grantHistory, setGrantHistory] = useState(false);
  const withHistory =
    !withoutHistory && (profile.includeHistory || grantHistory);
  const [contextOpen, setContextOpen] = useState(false);
  const contextId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const last = turns.at(-1)?.id;
  useLayoutEffect(() => {
    const list = transcript.current;
    if (list && !contextOpen) list.scrollTop = list.scrollHeight;
  }, [last, pending, contextOpen, host]);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    input.style.height = 'auto';
    if (prompt && !pending) input.style.height = input.scrollHeight + 'px';
  }, [prompt, pending, host]);

  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [reading, setReading] = useState(false);
  const busy = waiting || switching || reading || !!navigation?.busy;
  const setError = (error: AiFeedback | null) =>
    update((old) => ({ ...old, error }));
  const locked = useRef(false);
  async function addFiles(chosen: File[]) {
    if (busy || locked.current || !chosen.length) return;
    locked.current = true;
    setReading(true);
    setError(null);
    try {
      const result = await readChatFiles(files, chosen, profile.provider);
      if (typeof result === 'string') setError(result);
      else {
        setFiles(result);
        field.current?.focus();
      }
    } finally {
      setReading(false);
      locked.current = false;
    }
  }
  const name = providerName(locale, profile.provider);
  const server = destination(profile.provider, profile.origin);
  const sendLabel = translate(locale, 'ai.send', { name });
  const attached = source === attach && !!source.text;
  const capacity = windowFor(profile, profile.model);
  const recent = useMemo(
    () =>
      recentTurns(profile, turns, {
        request: prompt,
        format: source.format,
        ...(scope ? { workspace: scope.payload } : {}),
        ...(attached ? { diagram: source.text } : {}),
        ...(files.length ? { files } : {}),
      }),
    [
      profile,
      turns,
      prompt,
      source.format,
      source.text,
      attached,
      scope,
      files,
    ],
  );
  const attachments =
    (scope ? scope.targets.size : 0) +
    Number(attached) +
    Number(!!recent.length && withHistory);
  const options = settings.profiles.flatMap((p) =>
    enabledModels(p).map((model) => ({
      profile: p,
      model,
      id: p.provider + ':' + model,
    })),
  );
  async function selectModel(id: string) {
    const option = options.find((item) => item.id === id);
    if (!option || busy || locked.current) return;
    locked.current = true;
    try {
      await change({
        action: 'select',
        profile: option.profile,
        model: option.model,
      });
      setSelection([]);
      setGeneration((n) => n + 1);
      setGrantHistory(false);
      setFiles([]);
      setAttach(null);
      setContextOpen(false);
    } catch (e) {
      setError(aiError(e));
    } finally {
      locked.current = false;
    }
  }
  async function send() {
    if (!native || busy || locked.current || !prompt.trim() || scope === false)
      return;
    const history = withHistory
      ? recent.map(({ prompt, answer }) => ({ prompt, answer }))
      : [];
    if (byteSize(prompt) > 8192) {
      setError('ai.invalid');
      return;
    }
    locked.current = true;
    const started = Date.now();
    const sentFiles = files.length ? files.map(fileLabel) : undefined;
    update((old) => ({
      ...old,
      waiting: true,
      pending: { text: prompt, started, sentFiles },
      // If sending fails, removed attachments must not free room for extra
      // history on retry. Successful replies reset this draft-only choice.
      withoutHistory:
        old.withoutHistory ||
        (profile.autoHistory && Boolean(files.length || attached || scope)),
      error: null,
    }));
    setContextOpen(false);
    setSelection([]);
    setGeneration((n) => n + 1);
    setAttach(null);
    setGrantHistory(false);
    setFiles([]);
    try {
      const {
        text: answer,
        usage,
        summary,
      } = await native.invoke<Reply>('ai_chat', {
        request: {
          profile,
          prompt,
          history,
          format: source.format,
          workspace: scope?.payload ?? null,
          ...(files.length ? { files } : {}),
          source: attached ? source.text : null,
        },
      });
      if (
        typeof answer !== 'string' ||
        !answer.trim() ||
        byteSize(answer) > 256 * 1024
      )
        throw new Error();
      const turn: Turn = {
        id: crypto.randomUUID(),
        prompt,
        sentFiles,
        answer,
        owner,
        capacity,
        usage,
        summary,
      };
      try {
        const actions = proposedActions(answer);
        if (Array.isArray(actions)) {
          turn.structured = true;
          const tool = actions.length === 1 && actions[0];
          if (tool?.op === 'createProject' && create) {
            turn.project = assistantProject(
              tool,
              () => crypto.randomUUID(),
              new Date().toISOString(),
            );
          } else if (
            tool?.op === 'tool' &&
            Object.keys(tool).length === 2 &&
            tools.some((item) => item.id === tool.name)
          ) {
            turn.tool = tool.name;
          } else if (scope)
            turn.plans = assistantPlans(
              scope,
              actions,
              () => crypto.randomUUID(),
              new Date().toISOString(),
            );
          else turn.invalid = true;
        } else if (!onReview) {
          const text = proposedDiagram(answer);
          if (text) {
            const format = text.trimStart().startsWith('digraph')
              ? 'dot'
              : text.trimStart().startsWith('#')
                ? 'md'
                : 'mmd';
            turn.project = compileDiagram(
              { format, text },
              true,
              t('project.untitled'),
              () => crypto.randomUUID(),
              new Date().toISOString(),
            );
          }
        }
      } catch {
        turn.invalid = true;
      }
      if (turn.project) turn.title = turn.project.manifest.title;
      else if (turn.plans)
        turn.title = turn.plans
          .map((plan) => plan.before.manifest.title)
          .join(', ');
      else if (turn.tool)
        turn.title = tools.find((item) => item.id === turn.tool)?.label;
      // Release full project snapshots when another answer arrives.
      update((old) => {
        // Evict the oldest replaceable turn without changing the order sent
        // to the provider. Keep the latest pending workbook across follow-ups.
        const pinned = !turn.project && old.turns.find((item) => item.project);
        const discard =
          old.turns.length >= 50
            ? old.turns.find((item) => item !== pinned)
            : undefined;
        const recent = old.turns
          .filter((item) => item !== discard)
          .map((item) => {
            if (item === pinned) {
              // Keep the unsaved proposal visible but never resurrect its payload
              // in a later request after it aged out of the sliding window.
              return discard && old.turns[0] === item
                ? { ...item, outsideHistory: true }
                : item;
            }
            const {
              id,
              prompt,
              sentFiles,
              answer,
              invalid,
              owner,
              capacity,
              outsideHistory,
              result,
              title,
              structured,
              usage,
              summary,
            } = item;
            return {
              id,
              prompt,
              sentFiles,
              answer,
              invalid,
              owner,
              capacity,
              outsideHistory,
              result,
              title,
              structured,
              usage,
              summary,
            };
          });
        return {
          ...old,
          draft: '',
          pending: undefined,
          withoutHistory: false,
          turns: [...recent, turn],
        };
      });
    } catch (e) {
      setError(aiError(e));
    } finally {
      locked.current = false;
      update((old) => ({ ...old, pending: undefined, waiting: false }));
    }
  }
  function finish(turn: Turn, result: MessageKey) {
    update((old) => ({
      ...old,
      turns: old.turns.map((item) =>
        item === turn
          ? {
              ...item,
              title: item.project?.manifest.title,
              project: undefined,
              result,
            }
          : item,
      ),
    }));
  }
  async function accept(turn: Turn) {
    if (!turn.project || !create || busy || locked.current) return;
    locked.current = true;
    update((old) => ({ ...old, waiting: true, error: null }));
    try {
      if (await create(turn.project)) finish(turn, 'ai.opened');
      else setError('ai.conflict');
    } catch {
      setError('ai.conflict');
    } finally {
      locked.current = false;
      update((old) => ({ ...old, waiting: false }));
    }
  }
  if (!host) return null;
  return createPortal(
    <section className="source-chat">
      <div
        className="ai-transcript"
        role="log"
        aria-label={t('source.chat')}
        ref={transcript}
      >
        {turns.map((turn) => {
          // Commands and approvals refer to the page that issued the request.
          const current = turn.owner === owner;
          const tool = current && tools.find((item) => item.id === turn.tool);
          const structured =
            turn.project || turn.result || turn.structured || turn.invalid;
          const proposal = !structured && proposedDiagram(turn.answer);
          return (
            <div key={turn.id} className="ai-turn">
              <ChatPrompt text={turn.prompt} sentFiles={turn.sentFiles} />
              <div className="ai-answer">
                {turn.summary && (
                  <details className="ai-summary">
                    <summary>{t('ai.reasoningSummary')}</summary>
                    <p dir="auto">{turn.summary}</p>
                  </details>
                )}
                {turn.project && create ? (
                  <>
                    <strong dir="auto">{turn.project.manifest.title}</strong>
                    <ul>
                      {turn.project.documents.map((doc) => (
                        <li key={doc.id}>
                          <details className="ai-document">
                            <summary>
                              <bdi>{doc.title}</bdi> ·{' '}
                              <bdi>
                                {doc.pages.map((page) => page.title).join(', ')}
                              </bdi>
                            </summary>
                            {doc.pages.map((page) => (
                              <div key={page.id}>
                                <bdi>{page.title}</bdi>
                                <pre dir="ltr">{diagramSource(page)?.text}</pre>
                              </div>
                            ))}
                          </details>
                        </li>
                      ))}
                    </ul>
                    <div className="ai-actions">
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() => finish(turn, 'project.cancel')}
                      >
                        {t('project.cancel')}
                      </button>
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() => void accept(turn)}
                      >
                        {t('ai.create')}
                      </button>
                    </div>
                  </>
                ) : turn.result === 'ai.opened' ? (
                  <span role="status">
                    {translate(locale, 'ai.opened', {
                      title: turn.title ?? '',
                    })}
                  </span>
                ) : turn.title && !tool && !(current && turn.plans?.length) ? (
                  <bdi>{turn.title}</bdi>
                ) : null}
                {!structured &&
                  (proposal ? (
                    <pre dir="auto">{turn.answer}</pre>
                  ) : (
                    <div className="ai-reply" dir="auto">
                      {turn.answer}
                    </div>
                  ))}
                {turn.invalid && (
                  <p className="source-feedback" role="alert">
                    {t('ai.reject')}
                  </p>
                )}
                {tool && (
                  <button
                    className="button"
                    disabled={busy || tool.disabled}
                    onClick={tool.run}
                  >
                    {tool.label}
                  </button>
                )}
                {current &&
                  turn.plans?.map((plan) => (
                    <AiReview
                      key={plan.before.manifest.projectId}
                      plan={plan}
                      locale={locale}
                      busy={busy || Boolean(navigation?.busy)}
                    />
                  ))}
                {current && onReview && proposal && (
                  <button
                    className="button"
                    disabled={busy}
                    type="button"
                    onClick={() => onReview?.(proposal)}
                  >
                    {t('source.review')}
                  </button>
                )}

                {profile.showUsage && (
                  <Usage turn={turn} locale={locale} capacity={turn.capacity} />
                )}
              </div>
            </div>
          );
        })}
        {pending && (
          <div className="ai-turn">
            <ChatPrompt text={pending.text} sentFiles={pending.sentFiles} />
            <Progress locale={locale} started={pending.started} />
          </div>
        )}
      </div>
      <div className="ai-footer">
        {error && (
          <p role="alert" className="source-feedback">
            {feedbackText(locale, error)}
          </p>
        )}
        {scope === false && (
          <p role="alert" className="source-feedback">
            {t('ai.large')}
          </p>
        )}
        <div hidden={!contextOpen} className="ai-context" id={contextId}>
          <div className="ai-context-header">
            <strong>{t('ai.context')}</strong>
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('office.close')}
              onClick={() => {
                setContextOpen(false);
                field.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          </div>
          <p>{t('ai.scope')}</p>
          {turns.length > 0 && (
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={withHistory}
                disabled={busy}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setGrantHistory(checked);
                  update((old) => ({ ...old, withoutHistory: !checked }));
                }}
              />
              {t('ai.history')}
            </label>
          )}
          {!!turns.length && (
            <details className="ai-memory-preview">
              <summary>
                {t('ai.preview')} ·{' '}
                {translate(locale, 'ai.historyCount', {
                  count: String(recent.length),
                  total: String(turns.length),
                })}
              </summary>
              {recent.map(({ id, prompt, answer }) => (
                <div key={id}>
                  <bdi>{prompt}</bdi>
                  <pre dir="auto">{answer}</pre>
                </div>
              ))}
            </details>
          )}
          {!!turns.length && !recent.length && (
            <p role="status">
              {t(
                profile.autoHistory &&
                  files.some((file) => file.mime !== 'text/plain')
                  ? 'ai.filesNoHistory'
                  : profile.autoHistory && !capacity
                    ? 'ai.noWindow'
                    : 'ai.noHistoryRoom',
              )}
            </p>
          )}
          {source.text && (
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={attached}
                disabled={busy}
                onChange={(event) =>
                  setAttach(event.target.checked ? source : null)
                }
              />
              {t('ai.attach')}
            </label>
          )}
          {attached && <pre dir="ltr">{source.text}</pre>}
          <AiWorkspace
            key={generation}
            locale={locale}
            selection={selection}
            onChange={setSelection}
            busy={busy}
          />
          {scope && (
            <details className="ai-share">
              <summary>
                {translate(locale, 'ai.selection', {
                  count: String(scope.targets.size),
                })}
              </summary>
              <pre dir="ltr">{scope.payload}</pre>
            </details>
          )}
        </div>
        {reading && <p role="status">{t('ai.filesReading')}</p>}
        <AiFileList
          files={files}
          busy={busy}
          locale={locale}
          target={name + ' · ' + server}
          onRemove={(file) => {
            setFiles(files.filter((item) => item !== file));
            setError(null);
            field.current?.focus();
          }}
        />
        <div className="ai-composer">
          <textarea
            ref={field}
            aria-label={t('ai.prompt')}
            placeholder={t('ai.prompt')}
            title={t('ai.keys')}
            rows={2}
            dir="auto"
            value={pending ? '' : prompt}
            readOnly={busy}
            maxLength={8192}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && contextOpen) {
                event.preventDefault();
                event.stopPropagation();
                setContextOpen(false);
                return;
              }
              if (
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229 &&
                !event.shiftKey &&
                !event.altKey &&
                !event.metaKey &&
                !event.ctrlKey
              ) {
                event.preventDefault();
                if (!event.repeat) void send();
              }
            }}
            onChange={(event) => {
              const draft = event.currentTarget.value;
              update((old) => ({ ...old, draft }));
            }}
          />
          <div className="ai-controls">
            <button
              className="office-tool-button ai-add"
              type="button"
              aria-expanded={contextOpen}
              aria-controls={contextId}
              aria-label={t('ai.context')}
              title={t('ai.context')}
              disabled={busy}
              onClick={() => setContextOpen(!contextOpen)}
            >
              <Icon name={contextOpen ? 'close' : 'plus'} />
              {attachments > 0 && <b>{attachments}</b>}
            </button>
            <input
              ref={picker}
              type="file"
              hidden
              className="ai-file-picker"
              multiple
              accept={acceptedFiles(profile.provider)}
              disabled={busy}
              aria-label={t('ai.filesAdd')}
              onChange={(event) => {
                const chosen = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                void addFiles(chosen);
              }}
            />
            <button
              type="button"
              className="office-tool-button ai-clip"
              aria-label={t('ai.filesAdd')}
              aria-description={
                files.length
                  ? files.map((item) => item.name).join(', ')
                  : t('ai.filesHint')
              }
              title={[
                t('ai.filesAdd'),
                t('ai.filesHint'),
                t('ai.filesLimit'),
              ].join('\n')}
              disabled={busy || files.length >= 4}
              onClick={() => picker.current?.click()}
            >
              <Icon name="paperclip" />
              {files.length > 0 && <b aria-hidden="true">{files.length}</b>}
            </button>
            {navigation?.assistant && (
              <button
                className="office-tool-button"
                aria-label={t('office.settings')}
                title={t('office.settings')}
                disabled={busy}
                onClick={navigation.assistant.settings}
              >
                <Icon name="settings" />
              </button>
            )}
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('ai.clear')}
              title={t('ai.clear')}
              disabled={
                busy ||
                (!prompt &&
                  !turns.length &&
                  !selection.length &&
                  !files.length &&
                  !attached &&
                  !error)
              }
              onClick={() => {
                update((old) => ({
                  ...old,
                  draft: '',
                  turns: [],
                  error: null,
                  withoutHistory: false,
                }));
                setSelection([]);
                setFiles([]);
                setAttach(null);
                setGeneration((n) => n + 1);
                setContextOpen(false);
                setGrantHistory(false);
                field.current?.focus();
              }}
            >
              <Icon name="trash" />
            </button>
            <div className="ai-submit">
              {options.length > 1 && (
                <select
                  className="ai-chat-model"
                  aria-label={t('ai.switchModel')}
                  title={name + ' · ' + profile.model + ' · ' + server}
                  value={profile.provider + ':' + profile.model}
                  disabled={busy}
                  onChange={(event) =>
                    void selectModel(event.currentTarget.value)
                  }
                >
                  {options.map((item) => (
                    <option value={item.id} key={item.id} dir="ltr">
                      {settings.profiles.length > 1
                        ? providerName(locale, item.profile.provider) +
                          ' · ' +
                          item.model
                        : item.model}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="button primary ai-send"
                aria-label={sendLabel}
                aria-description={profile.model + ' · ' + server}
                title={sendLabel + ' · ' + profile.model + ' · ' + server}
                disabled={busy || !prompt.trim() || scope === false}
                onClick={() => {
                  field.current?.focus();
                  void send();
                }}
              >
                <Icon name="arrow" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>,
    host,
  );
}
