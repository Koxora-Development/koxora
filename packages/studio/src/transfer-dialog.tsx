import { useEffect, useState } from 'react';
import { activePageId, type ProjectTransfer } from '@koxora/editor-core';
import { translate, type MessageKey } from '@koxora/i18n';
import type { OpenProject, ProjectSummary } from '@koxora/persistence';
import { ProjectError, type Project } from '@koxora/project';
import { Dialog } from '@koxora/ui';

export interface TransferDestination {
  id: string;
  documentId?: string;
  index?: number;
  token?: string;
}

export interface TransferActions {
  onTransferDialog: (open: boolean) => void;
  loadTarget: (id: string) => Promise<OpenProject>;
  onTransfer: (
    command: ProjectTransfer,
    target: OpenProject,
    name: string,
    origin?: OpenProject,
  ) => Promise<boolean>;
}

function label(
  item: { id: string; title: string | null },
  list: { title: string | null }[],
) {
  return list.some((other) => other !== item && other.title === item.title)
    ? item.title + ' · ' + item.id.slice(-8)
    : item.title;
}

export function TransferDialog({
  source,
  origin,
  row,
  items,
  initial,
  locale,
  busy,
  error,
  onTransferDialog,
  loadTarget,
  onTransfer,
  onClose,
}: TransferActions & {
  source: Project;
  origin?: OpenProject;
  row: { id: string; kind: 'document' | 'page'; title: string };
  items: ProjectSummary[];
  initial?: TransferDestination;
  locale: string;
  busy: boolean;
  error: MessageKey | null;
  onClose: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const candidates = items.filter(
    (p) => p.id !== source.manifest.projectId && p.title !== null,
  );
  const [id, setId] = useState(initial?.id ?? candidates[0]?.id ?? '');
  const [opened, setOpened] = useState<OpenProject | null>(null);
  const [position, setPosition] = useState<number>();
  const [useDrop, setUseDrop] = useState(true);
  const [documentId, setDocumentId] = useState('');
  const [loadingError, setLoadingError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    onTransferDialog(true);
    return () => onTransferDialog(false);
  }, [onTransferDialog]);
  useEffect(() => {
    if (!id) return;
    let active = true;
    void loadTarget(id).then(
      (result) => {
        if (!active) return;
        if (
          result.recovered ||
          result.project.manifest.projectId !== id ||
          (useDrop &&
            initial?.token !== undefined &&
            result.token !== initial.token)
        ) {
          setLoadingError('project.error.conflict');
          return;
        }
        const selected = activePageId(result.project);
        const doc = result.project.documents.find((d) =>
          d.pages.some((p) => p.id === selected),
        );
        setDocumentId(
          (useDrop && initial?.documentId) ||
            doc?.id ||
            result.project.documents[0].id,
        );
        setPosition(useDrop ? initial?.index : undefined);
        setOpened(result);
      },
      (e: unknown) => {
        if (active)
          setLoadingError(
            `project.error.${e instanceof ProjectError ? e.code : 'storage'}`,
          );
      },
    );
    return () => {
      active = false;
    };
  }, [id, loadTarget, useDrop, initial]);
  // The list may predate a rename in another window. Confirm the title
  // from the same revision whose token is used for the write.
  const projects = candidates.map((p) =>
    p.id === opened?.project.manifest.projectId
      ? { ...p, title: opened.project.manifest.title }
      : p,
  );
  const documents = opened?.project.documents ?? [];
  const page = row.kind === 'page';
  const pages = source.documents.flatMap((d) =>
    d.pages.filter((p) => (page ? p.id === row.id : d.id === row.id)),
  );
  const blank = page
    ? source.documents.some(
        (d) => d.pages.length === 1 && d.pages[0].id === row.id,
      )
    : source.documents.length === 1;
  const targets = new Set(pages.flatMap((p) => p.nodes.map((n) => n.id)));
  const hasData =
    pages.some((p) => p.nodes.some((n) => n.dataBindings.length > 0)) ||
    source.documents.some((d) =>
      d.actions.some(
        (a) => targets.has(a.targetId) && a.operation === 'filter',
      ),
    );
  const siblings = page
    ? documents.find((d) => d.id === documentId)?.pages
    : documents;
  const index = position ?? siblings?.length ?? 0;
  const ready =
    opened &&
    opened.project.manifest.projectId === id &&
    projects.some((p) => p.id === id) &&
    siblings &&
    index >= 0 &&
    index <= siblings.length;
  async function submit() {
    if (!opened || !ready || saving || busy || failed) return;
    setSaving(true);
    try {
      const ok = await onTransfer(
        page
          ? { kind: 'page', id: row.id, documentId, index }
          : { kind: 'document', id: row.id, index },
        opened,
        row.title,
        origin,
      );
      if (ok) onClose();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      title={translate(
        locale,
        page ? 'tree.transferPage' : 'tree.transferDocument',
        { name: row.title },
      )}
      onCancel={() => {
        if (!saving) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {!projects.length ? (
          <p>{t('tree.transferEmpty')}</p>
        ) : (
          <>
            <label>
              {t('tree.transferProject')}
              <select
                value={id}
                disabled={saving}
                onChange={(event) => {
                  setUseDrop(false);
                  setId(event.target.value);
                  setOpened(null);
                  setLoadingError(null);
                  setFailed(false);
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {label(p, projects)}
                  </option>
                ))}
              </select>
            </label>
            {page && opened && (
              <label>
                {t('tree.transferDestination')}
                <select
                  value={documentId}
                  disabled={saving}
                  onChange={(event) => {
                    setDocumentId(event.target.value);
                    setPosition(undefined);
                  }}
                >
                  {documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      {label(d, documents)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {opened && siblings && (
              <label>
                {t('tabs.position')}
                <select
                  value={index}
                  disabled={saving}
                  onChange={(event) => setPosition(Number(event.target.value))}
                >
                  {Array.from({ length: siblings.length + 1 }, (_, i) => (
                    <option value={i} key={i}>
                      {i + 1} ·{' '}
                      {i === siblings.length
                        ? t('tree.atEnd')
                        : translate(locale, 'tree.before', {
                            name: label(siblings[i], siblings) ?? '',
                          })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!opened && !loadingError && (
              <p role="status">{t('operation.loading')}</p>
            )}
            <p>{t('tree.transferInfo')}</p>
            {blank && (
              <p>
                {t(
                  page
                    ? 'tree.transferBlankPage'
                    : 'tree.transferBlankDocument',
                )}
              </p>
            )}
            {hasData && <p>{t('tree.transferData')}</p>}
          </>
        )}
        {loadingError && <p role="alert">{t(loadingError)}</p>}
        {failed && <p role="alert">{t(error ?? 'tree.transferBlocked')}</p>}
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            disabled={saving}
            onClick={onClose}
          >
            {t('project.cancel')}
          </button>
          <button
            className="button primary"
            disabled={!ready || saving || busy || failed}
          >
            {t(saving ? 'project.saving' : 'tabs.moveConfirm')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
