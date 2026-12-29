import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import type {
  AssistantPlan,
  AssistantSelection,
  AssistantOperation,
} from '@koxora/editor-core';
import type { Project } from '@koxora/project';
import { NavigationContext } from './navigation-context';

import { localNames, type ProjectAccess } from './ai-project-scope';
import { useAi } from './ai-context';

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
  const projectNames = localNames(navigation.projects, loaded);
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
            {choices.map(({ id }) => (
              <option key={id} value={id}>
                {projectNames(id)}
              </option>
            ))}
          </select>
        )}
        {failed && <p role="alert">{t('project.error.missing')}</p>}
        {loaded.map((project) => {
          const item = selection.find((s) => s.project === project);
          const documents = localNames(project.documents);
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
                label={projectNames(project.manifest.projectId)}
                ids={project.documents.flatMap((d) => d.pages.map((p) => p.id))}
                {...props}
              />
              {project.documents.map((doc) => {
                const pages = localNames(doc.pages);
                return (
                  <div key={doc.id}>
                    <Check
                      label={documents(doc.id)}
                      ids={doc.pages.map((p) => p.id)}
                      {...props}
                    />
                    {doc.pages.map((page) => (
                      <div key={page.id}>
                        <Check
                          label={pages(page.id)}
                          ids={[page.id]}
                          {...props}
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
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
  deleteProject: 'tree.deleteProject',
  deleteDocument: 'tree.deleteDocument',
  deletePage: 'tabs.delete',
  deleteShape: 'editing.delete',
  diagram: 'import.graph.title',
  shape: 'office.menu.insertShapes',
  connect: 'office.menu.insertConnections',
  move: 'ai.move',
  label: 'diagram.label',
  cell: 'shape.table',
  color: 'office.property.format',
  stack: 'stack.heading',
  tidy: 'arrange.tidy',
};

export function AiReview({
  plan,
  locale,
  busy,
  reviewAccess,
  onCommitted,
  remaining = [],
  conflict = false,
}: {
  plan: AssistantPlan;
  locale: string;
  busy: boolean;
  reviewAccess?: ProjectAccess;
  onCommitted?: (id: string, token: string) => void;
  remaining?: AssistantPlan[];
  conflict?: boolean;
}) {
  const navigation = useContext(NavigationContext);
  const access = useAi()?.conversation.access;
  const granted = !!reviewAccess && reviewAccess === access;
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = granted;
    return () => {
      live.current = false;
    };
  }, [granted]);
  const [result, setResult] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const t = (key: MessageKey) => translate(locale, key);
  if (!navigation?.assistant) return null;
  const assistant = navigation.assistant;
  const batch = [plan, ...remaining];
  const deletion = batch.some((p) => p.deletion);
  const trash = plan.changes.some((c) => c.op === 'deleteProject');
  const active =
    assistant.current === plan.before &&
    plan.before.manifest.title === plan.after.manifest.title;
  async function save(copy: boolean) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      if (!copy && reviewAccess) {
        const status = await assistant.savePlans(
          batch,
          reviewAccess,
          () => live.current,
          true,
          undefined,
          onCommitted,
        );
        setResult(status);
        if (status === 'ai.conflict') lock.current = false;
        return;
      }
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
      {reviewAccess && !result && <p role="status">{t('ai.reviewRequired')}</p>}
      {batch.map((p) => (
        <PlanDetails
          key={p.before.manifest.projectId}
          plan={p}
          locale={locale}
        />
      ))}
      {trash && !result && <p>{t('tree.deleteProjectWarning')}</p>}
      {result && (
        <p role="status">
          {result === 'ai.savedProjects' || result === 'ai.trashed'
            ? translate(locale, result, {
                title: batch.map((p) => p.after.manifest.title).join(', '),
              })
            : t(result)}
        </p>
      )}
      {(!result || result === 'ai.conflict') && (
        <>
          {!conflict && (reviewAccess ? granted : active) && (
            <button
              className="button primary"
              disabled={saving || busy}
              onClick={() => void save(false)}
            >
              {t(deletion ? 'editing.delete' : 'ai.apply')}
            </button>
          )}
          {!deletion && !remaining.length && (
            <button
              className="button"
              disabled={saving || busy}
              onClick={() => void save(true)}
            >
              {t('ai.saveCopy')}
            </button>
          )}
          {reviewAccess && (
            <button
              className="button"
              disabled={saving || busy}
              onClick={() => setResult('project.cancel')}
            >
              {t('project.cancel')}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function PlanDetails({
  plan,
  locale,
}: {
  plan: AssistantPlan;
  locale: string;
}) {
  const navigation = useContext(NavigationContext)!;
  const t = (key: MessageKey) => translate(locale, key);
  const projectNames = localNames(navigation.projects, [plan.before]);
  const documents = localNames(plan.before.documents);
  const pages = new Map(
    plan.before.documents.map((doc) => [doc.id, localNames(doc.pages)]),
  );
  return (
    <>
      <h4>
        <bdi>{projectNames(plan.before.manifest.projectId)}</bdi>
      </h4>
      {plan.changes.map(
        (
          {
            page,
            pageId,
            document,
            documentId,
            summary,
            position,
            details,
            op,
          },
          i,
        ) => (
          <details key={i}>
            <summary>
              {op !== 'renameProject' &&
                op !== 'deleteProject' &&
                op !== 'newDocument' && (
                  <>
                    <bdi>{documents(documentId, document)}</bdi>
                    {op !== 'renameDocument' &&
                      op !== 'deleteDocument' &&
                      op !== 'newPage' &&
                      op !== 'diagram' && (
                        <>
                          {' '}
                          /{' '}
                          <bdi>
                            {pages.get(documentId)?.(pageId, page) ?? page}
                          </bdi>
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
    </>
  );
}
