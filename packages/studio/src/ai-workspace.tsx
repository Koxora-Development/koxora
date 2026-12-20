import { useContext, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import type {
  AssistantPlan,
  AssistantSelection,
  AssistantOperation,
} from '@koxora/editor-core';
import type { Project } from '@koxora/project';
import { NavigationContext } from './navigation-context';

function Check({
  ids,
  selection,
  label,
  onChange,
}: {
  ids: string[];
  selection: string[];
  label: string;
  onChange: (ids: string[]) => void;
}) {
  const selected = new Set(selection);
  const all = ids.every((id) => selected.has(id));
  return (
    <label className="checkbox-label">
      <input
        type="checkbox"
        checked={all}
        ref={(input) => {
          if (input)
            input.indeterminate = !all && ids.some((id) => selected.has(id));
        }}
        onChange={() => {
          const next = new Set(selected);
          for (const id of ids) {
            if (all) next.delete(id);
            else next.add(id);
          }
          onChange([...next]);
        }}
      />
      <bdi>{label}</bdi>
    </label>
  );
}

export function AiWorkspace({
  locale,
  selection,
  onChange,
  busy,
}: {
  locale: string;
  selection: AssistantSelection[];
  onChange: (next: AssistantSelection[]) => void;
  busy: boolean;
}) {
  const navigation = useContext(NavigationContext);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<Project[]>([]);
  const t = (key: MessageKey) => translate(locale, key);
  if (!navigation?.assistant) return null;
  const choices = navigation.projects.filter(
    (p) =>
      p.title !== null && !loaded.some((v) => v.manifest.projectId === p.id),
  );
  async function load(id: string) {
    if (!navigation || loading || !id) return;
    setLoading(true);
    setFailed(false);
    try {
      const project = await navigation.loadProject(id);
      if (project.manifest.projectId !== id) throw new Error();
      setLoaded((previous) => [...previous, project]);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="ai-picker">
      <fieldset disabled={busy || navigation.busy || loading}>
        {!!choices.length && (
          <select
            aria-label={t('ai.choose')}
            value=""
            disabled={loaded.length >= 16}
            onChange={(event) => void load(event.target.value)}
          >
            <option value="">{t('ai.choose')}</option>
            {choices.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        )}
        {failed && <p role="alert">{t('project.error.missing')}</p>}
        {loaded.map((project) => {
          const item = selection.find((s) => s.project === project);
          const props = {
            selection: item?.pages ?? [],
            onChange: (pages: string[]) => {
              const other = selection.filter((s) => s !== item);
              onChange(pages.length ? [...other, { project, pages }] : other);
            },
          };
          return (
            <div key={project.manifest.projectId} className="ai-project">
              <Check
                label={project.manifest.title}
                ids={project.documents.flatMap((d) => d.pages.map((p) => p.id))}
                {...props}
              />
              {project.documents.map((doc) => (
                <div key={doc.id}>
                  <Check
                    label={doc.title}
                    ids={doc.pages.map((p) => p.id)}
                    {...props}
                  />
                  {doc.pages.map((page) => (
                    <div key={page.id}>
                      <Check label={page.title} ids={[page.id]} {...props} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </fieldset>
      {loaded.length > 0 && <p>{t('ai.share')}</p>}
    </div>
  );
}

const operations: Record<AssistantOperation, MessageKey> = {
  renameProject: 'editing.rename',
  renameDocument: 'tabs.renameDocument',
  renamePage: 'tabs.rename',
  newDocument: 'tabs.newDocument',
  newPage: 'tabs.newPage',
  duplicatePage: 'tabs.duplicate',
  diagram: 'import.graph.title',
  shape: 'office.menu.insertShapes',
  connect: 'office.menu.insertConnections',
  move: 'ai.move',
  label: 'diagram.label',
  cell: 'shape.table',
  color: 'diagram.fill',
  stack: 'stack.heading',
  tidy: 'arrange.tidy',
};

export function AiReview({
  plan,
  locale,
  busy,
}: {
  plan: AssistantPlan;
  locale: string;
  busy: boolean;
}) {
  const assistant = useContext(NavigationContext)?.assistant;
  const [result, setResult] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const t = (key: MessageKey) => translate(locale, key);
  if (!assistant) return null;
  const active =
    assistant.current === plan.before &&
    plan.before.manifest.title === plan.after.manifest.title;
  async function save(copy: boolean) {
    if (!assistant || lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      const ok = copy
        ? await assistant.saveCopy(plan.after)
        : assistant.apply(plan);
      setResult(ok ? (copy ? 'ai.copied' : 'ai.applied') : 'ai.conflict');
      if (!ok) lock.current = false;
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="ai-review">
      <h4>
        <bdi>{plan.before.manifest.title}</bdi>
      </h4>
      {plan.changes.map(
        ({ page, document, summary, position, details, op }, i) => (
          <details key={i}>
            <summary>
              {op !== 'renameProject' && op !== 'newDocument' && (
                <>
                  <bdi>{document}</bdi>
                  {op !== 'renameDocument' &&
                    op !== 'newPage' &&
                    op !== 'diagram' && (
                      <>
                        {' '}
                        / <bdi>{page}</bdi>
                      </>
                    )}{' '}
                  ·{' '}
                </>
              )}
              {position ? t(`stack.${position}`) : t(operations[op])}
              {summary && (
                <strong>
                  <bdi>{summary}</bdi>
                </strong>
              )}
            </summary>
            <pre dir="ltr">{details}</pre>
          </details>
        ),
      )}
      {result && <p role="status">{t(result)}</p>}
      {(!result || result === 'ai.conflict') && (
        <>
          {active && (
            <button
              className="button primary"
              disabled={saving || busy}
              onClick={() => void save(false)}
            >
              {t('ai.apply')}
            </button>
          )}
          <button
            className="button"
            disabled={saving || busy}
            onClick={() => void save(true)}
          >
            {t('ai.saveCopy')}
          </button>
        </>
      )}
    </section>
  );
}
