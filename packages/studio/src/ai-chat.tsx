import { useContext, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import { NavigationContext } from './navigation-context';
import { AiWorkspace, AiReview } from './ai-workspace';
import {
  assistantScope,
  assistantProject,
  compileDiagram,
  assistantPlans,
  proposedActions,
  type AssistantSelection,
  type DiagramSource,
} from '@koxora/editor-core';
import { aiError, names, useAi, type Profile, type Turn } from './ai-context';
import { native } from './native-core';

const byteSize = (s: string) => new TextEncoder().encode(s).length;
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
    conversation: { draft: prompt, turns, waiting, error },
    update,
  } = useAi()!;
  const owner = useId();
  const [attach, setAttach] = useState<DiagramSource | null>(null);
  const [withHistory, setWithHistory] = useState(false);

  const busy = waiting || !!navigation?.busy;
  const setError = (error: MessageKey | null) =>
    update((old) => ({ ...old, error }));
  const locked = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const attached = source === attach && !!source.text;
  async function send() {
    if (!native || busy || locked.current || !prompt.trim() || scope === false)
      return;
    const history = withHistory
      ? turns.map(({ prompt, answer }) => ({ prompt, answer }))
      : [];
    if (
      byteSize(prompt) > 8192 ||
      history.reduce(
        (n, item) => n + byteSize(item.prompt) + byteSize(item.answer),
        0,
      ) >
        256 * 1024
    ) {
      setError('ai.invalid');
      return;
    }
    locked.current = true;
    update((old) => ({ ...old, waiting: true, error: null }));
    setSelection([]);
    setGeneration((n) => n + 1);
    setAttach(null);
    setWithHistory(false);
    try {
      const answer = await native.invoke<string>('ai_chat', {
        request: {
          profile,
          prompt,
          history,
          format: source.format,
          workspace: scope?.payload ?? null,
          source: attached ? source.text : null,
        },
      });
      if (
        typeof answer !== 'string' ||
        !answer.trim() ||
        byteSize(answer) > 256 * 1024
      )
        throw new Error();
      const turn: Turn = { id: crypto.randomUUID(), prompt, answer, owner };
      try {
        const actions = proposedActions(answer);
        if (Array.isArray(actions)) {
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
      // Release full project snapshots when another answer arrives.
      update((old) => {
        // Evict the oldest replaceable turn without changing the order sent
        // to the provider. Keep the latest pending workbook across follow-ups.
        const pinned = !turn.project && old.turns.find((item) => item.project);
        const discard =
          old.turns.length >= 4
            ? old.turns.find((item) => item !== pinned)
            : undefined;
        const recent = old.turns
          .filter((item) => item !== discard)
          .map((item) => {
            if (item === pinned) return item;
            const { id, prompt, answer, invalid, owner, result } = item;
            return { id, prompt, answer, invalid, owner, result };
          });
        return { ...old, draft: '', turns: [...recent, turn] };
      });
      requestAnimationFrame(() =>
        bottom.current?.scrollIntoView({ block: 'nearest' }),
      );
    } catch (e) {
      setError(aiError(e));
    } finally {
      locked.current = false;
      update((old) => ({ ...old, waiting: false }));
    }
  }
  function finish(turn: Turn, result: MessageKey) {
    update((old) => ({
      ...old,
      turns: old.turns.map((item) =>
        item === turn ? { ...item, project: undefined, result } : item,
      ),
    }));
  }
  async function accept(turn: Turn) {
    if (!turn.project || !create || busy || locked.current) return;
    locked.current = true;
    update((old) => ({ ...old, waiting: true, error: null }));
    try {
      if (await create(turn.project)) finish(turn, 'project.saved');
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
      <div className="ai-state">
        <strong>
          {names[profile.provider]} · <bdi>{profile.model}</bdi>
        </strong>
        {(prompt || turns.length > 0 || selection.length > 0 || attached) && (
          <button
            className="office-tool-button"
            aria-label={t('ai.clear')}
            title={t('ai.clear')}
            disabled={busy}
            onClick={() => {
              update((old) => ({ ...old, draft: '', turns: [], error: null }));
              setSelection([]);
              setAttach(null);
              setGeneration((n) => n + 1);
              setWithHistory(false);
            }}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      <p dir="ltr">
        {profile.origin ||
          (profile.provider === 'openai'
            ? 'https://api.openai.com'
            : 'https://api.anthropic.com')}
      </p>
      {turns.map((turn) => {
        // Commands and approvals refer to the page that issued the request.
        const current = turn.owner === owner;
        const tool = current && tools.find((item) => item.id === turn.tool);
        const proposal =
          current &&
          !turn.result &&
          !!onReview &&
          !turn.project &&
          !turn.invalid &&
          !turn.plans &&
          !tool &&
          proposedDiagram(turn.answer);
        return (
          <div key={turn.id} className="ai-turn">
            <p dir="auto">{turn.prompt}</p>
            {turn.project && create ? (
              <>
                <strong dir="auto">{turn.project.manifest.title}</strong>
                <ul>
                  {turn.project.documents.map((doc) => (
                    <li key={doc.id}>
                      <bdi>{doc.title}</bdi> ·{' '}
                      <bdi>
                        {doc.pages.map((page) => page.title).join(', ')}
                      </bdi>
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
            ) : turn.result ? (
              turn.result === 'project.saved' && (
                <strong role="status">{t(turn.result)}</strong>
              )
            ) : (
              <pre dir="auto">{turn.answer}</pre>
            )}
            {(turn.project || turn.result) && (
              <details>
                <summary>{t('ai.response')}</summary>
                <pre dir="auto">{turn.answer}</pre>
              </details>
            )}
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
            {proposal && (
              <button
                className="button"
                disabled={busy}
                type="button"
                onClick={() => onReview?.(proposal)}
              >
                {t('source.review')}
              </button>
            )}
          </div>
        );
      })}
      <div ref={bottom} />
      <label>
        {t('ai.prompt')}
        <textarea
          value={prompt}
          dir="auto"
          disabled={busy}
          maxLength={8192}
          onChange={(event) => {
            const draft = event.currentTarget.value;
            update((old) => ({ ...old, draft }));
          }}
        />
      </label>
      <p>{t('ai.scope')}</p>
      <AiWorkspace
        key={generation}
        locale={locale}
        selection={selection}
        onChange={setSelection}
        busy={busy}
      />
      {scope === false && (
        <p className="source-feedback" role="alert">
          {t('ai.large')}
        </p>
      )}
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
      {turns.length > 0 && (
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={withHistory}
            disabled={busy}
            onChange={(event) => setWithHistory(event.target.checked)}
          />
          {t('ai.history')}
        </label>
      )}
      {error && (
        <p role="alert" className="source-feedback">
          {t(error)}
        </p>
      )}
      <button
        type="button"
        className="button primary"
        disabled={busy || !prompt.trim() || scope === false}
        onClick={() => void send()}
      >
        {waiting
          ? t('ai.wait')
          : translate(locale, 'ai.send', { name: names[profile.provider] })}
      </button>
    </section>,
    host,
  );
}
