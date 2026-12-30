import { useEffect, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Dialog } from '@koxora/ui';
import { ProjectError } from '@koxora/project';
import {
  rowKey,
  validateSelection,
  type LibraryRow,
  type LibraryActions,
  type LibrarySnapshot,
  type BatchRequest,
} from './library-batch';
import './library-selection.css';

const titles = {
  rename: 'editing.rename',
  delete: 'editing.delete',
  duplicate: 'editing.duplicate',
  paste: 'tree.paste',
  move: 'tabs.moveConfirm',
} as const;
export interface Review {
  operation: BatchRequest['operation'];
  rows: LibraryRow[];
  initial?: LibraryRow;
}
export function BatchDialog({
  review,
  actions,
  onClose,
}: {
  review: Review;
  actions: LibraryActions;
  onClose: (changed: boolean) => void;
}) {
  const { operation, rows, initial } = review;
  const first = rows[0],
    projects = first.kind === 'project';
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(actions.locale, key, values);
  const { load, onDialog } = actions;
  const [prefix, setPrefix] = useState(''),
    [suffix, setSuffix] = useState('');
  const [targetId, setTargetId] = useState(
    initial?.projectId ?? actions.active ?? first.projectId,
  );
  const [sources, setSources] = useState<LibrarySnapshot[]>([]);
  const [destinationState, setDestination] = useState<
    LibrarySnapshot | 'conflict' | null
  >(null);
  const destination = destinationState === 'conflict' ? null : destinationState;
  const [documentId, setDocumentId] = useState('');
  const [index, setIndex] = useState<number>();
  const [saving, setSaving] = useState(false),
    [operationFailure, setFailure] = useState<MessageKey | null>(null),
    [failed, setFailed] = useState(false);
  // Changing the destination may resolve its conflict. Keep source and
  // submission errors until the review closes.
  const failure =
    operationFailure ??
    (destinationState === 'conflict' ? 'project.error.conflict' : null);
  const placing = !projects && (operation === 'move' || operation === 'paste');
  const same = targetId === first.projectId;
  const moving = operation === 'move' && same;
  useEffect(() => {
    onDialog(true);
    return () => onDialog(false);
  }, [onDialog]);
  useEffect(() => {
    if (actions.busy) return;
    let active = true;
    async function fetchSources() {
      const opened = [];
      for (const id of new Set(rows.map((r) => r.projectId))) {
        if (!active) return;
        opened.push(await load(id));
      }
      validateSelection(rows, opened);
      if (active) setSources(opened);
    }
    void fetchSources().catch((e: unknown) => {
      if (active)
        setFailure(
          e instanceof ProjectError
            ? 'project.error.conflict'
            : 'tree.batchBlocked',
        );
    });
    return () => {
      active = false;
    };
  }, [rows, load, actions.busy]);
  useEffect(() => {
    if (!placing || !sources.length) return;
    let active = true;
    void (same ? Promise.resolve(sources[0]) : load(targetId)).then(
      (target) => {
        if (!active) return;
        const docs = target.project.documents;
        const preset = initial?.projectId === targetId ? initial : undefined;
        if (
          preset?.revision !== undefined &&
          target.token !== preset.revision
        ) {
          setDestination('conflict');
          return;
        }
        const doc =
          docs.find(
            (d) =>
              d.id ===
              (preset?.kind === 'document' ? preset.id : preset?.parent),
          ) ?? docs[0];
        setDestination(target);
        setDocumentId(doc.id);
        const siblings = first.kind === 'page' ? doc.pages : docs;
        const at = siblings.findIndex((item) => item.id === preset?.id);
        setIndex(at >= 0 && !moving ? at : undefined);
      },
      () => {
        if (active) setDestination('conflict');
      },
    );
    return () => {
      active = false;
    };
  }, [targetId, sources, load, placing, same, first.kind, initial, moving]);
  const documents = destination?.project.documents ?? [];
  const siblings = (
    first.kind === 'document'
      ? documents
      : (documents.find((d) => d.id === documentId)?.pages ?? [])
  ).filter((s) => !moving || !rows.some((r) => r.id === s.id));
  const names = rows.map((r) =>
    operation === 'rename'
      ? (prefix + r.title + suffix).trim()
      : operation === 'duplicate' || (projects && operation === 'paste')
        ? t('tabs.copyName', { name: r.title })
        : r.title,
  );
  const ready =
    !saving &&
    !actions.locked &&
    !actions.busy &&
    !failure &&
    !failed &&
    sources.length > 0 &&
    (!placing || destination?.project.manifest.projectId === targetId) &&
    (operation !== 'rename' ||
      (names.some((n, i) => n !== rows[i].title) &&
        names.every((n) => n.length > 0 && n.length <= 1024)));
  const selectedIds = new Set(rows.map((r) => r.id));
  const selectedPages =
    sources[0]?.project.documents.flatMap((d) =>
      d.pages.filter((p) => selectedIds.has(d.id) || selectedIds.has(p.id)),
    ) ?? [];
  const nodes = selectedPages.flatMap((p) => p.nodes);
  const hasData =
    nodes.some((n) => n.dataBindings.length) ||
    sources[0]?.project.documents.some((d) =>
      d.actions.some(
        (a) =>
          a.operation === 'filter' && nodes.some((n) => n.id === a.targetId),
      ),
    );
  const suffixFor = (
    entry: { id: string; title: string | null },
    others: { id: string; title: string | null }[],
  ) =>
    others.some((o) => o.id !== entry.id && o.title === entry.title)
      ? ' · ' + entry.id.slice(-8)
      : '';
  const heading = t(titles[operation]);
  const list = actions.items.filter((item) => item.title !== null);
  async function submit() {
    if (!ready) return;
    setSaving(true);
    try {
      if (
        await actions.apply({
          operation,
          rows,
          sources,
          target: placing ? (destination ?? undefined) : undefined,
          titles: names,
          documentId,
          index: index ?? siblings.length,
        })
      )
        onClose(true);
      else setFailed(true);
    } catch {
      setFailure('tree.batchBlocked');
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      title={heading}
      className="library-review"
      onCancel={() => {
        if (!saving) onClose(false);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p>
          {t(
            operation === 'delete' ? 'tree.batchDelete' : 'tree.batchConfirm',
            { count: rows.length },
          )}
        </p>
        {operation === 'rename' && (
          <>
            <p>
              {t('tabs.name')} ·{' '}
              {new Set(rows.map((r) => r.title)).size === 1
                ? first.title
                : t('format.mixed')}
            </p>
            <label>
              {t('tree.batchPrefix')}
              <input
                value={prefix}
                maxLength={1024}
                onChange={(event) => setPrefix(event.target.value)}
                disabled={saving}
              />
            </label>
            <label>
              {t('tree.batchSuffix')}
              <input
                value={suffix}
                maxLength={1024}
                onChange={(event) => setSuffix(event.target.value)}
                disabled={saving}
              />
            </label>
          </>
        )}
        {placing && (
          <>
            <label>
              {t('tree.transferProject')}
              <select
                value={targetId}
                disabled={saving}
                onChange={(event) => {
                  setTargetId(event.target.value);
                  setDestination(null);
                  setIndex(undefined);
                }}
              >
                {list.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id === destination?.project.manifest.projectId
                      ? destination.project.manifest.title
                      : item.title}
                    {suffixFor(item, list)}
                  </option>
                ))}
              </select>
            </label>
            {destination && first.kind === 'page' && (
              <label>
                {t('tree.transferDestination')}
                <select
                  value={documentId}
                  disabled={saving}
                  onChange={(event) => {
                    setDocumentId(event.target.value);
                    setIndex(undefined);
                  }}
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                      {suffixFor(doc, documents)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {destination && (
              <label>
                {t('tabs.position')}
                <select
                  value={index ?? siblings.length}
                  disabled={saving}
                  onChange={(event) => setIndex(Number(event.target.value))}
                >
                  {siblings.map((s, i) => (
                    <option key={s.id} value={i}>
                      {i + 1} · {t('tree.before', { name: s.title })}
                    </option>
                  ))}
                  <option value={siblings.length}>
                    {siblings.length + 1} · {t('tree.atEnd')}
                  </option>
                </select>
              </label>
            )}
            {operation === 'move' && (
              <>
                {!same && <p>{t('tree.transferInfo')}</p>}
                {first.kind === 'page' &&
                  sources[0]?.project.documents.some(
                    (doc) =>
                      (!same || doc.id !== documentId) &&
                      doc.pages.every((p) => selectedIds.has(p.id)),
                  ) && <p>{t('tree.transferBlankPage')}</p>}
                {!same &&
                  first.kind === 'document' &&
                  sources[0]?.project.documents.every((d) =>
                    selectedIds.has(d.id),
                  ) && <p>{t('tree.transferBlankDocument')}</p>}
              </>
            )}
            {!same && hasData && <p>{t('tree.transferData')}</p>}
          </>
        )}
        <ul className="batch-review-list">
          {rows.map((row, i) => (
            <li key={rowKey(row)}>
              <bdi>
                {row.title}
                {suffixFor(row, rows)}
              </bdi>{' '}
              {row.title !== names[i] && (
                <>
                  → <bdi>{names[i]}</bdi>
                </>
              )}
            </li>
          ))}
        </ul>
        {projects && (operation === 'paste' || operation === 'duplicate') && (
          <p>
            {t('tree.transferProject')} · {t('project.recent')}
          </p>
        )}
        {!projects &&
          (placing
            ? targetId !== actions.active
            : first.projectId !== actions.active) &&
          !(operation === 'move' && !same) && <p>{t('tree.batchSaved')}</p>}
        {!sources.length && !failure && (
          <p role="status">{t('operation.loading')}</p>
        )}
        {(failure || failed) && (
          <p role="alert">
            {t(
              failure ??
                (actions.error === 'tree.transferBlocked'
                  ? 'tree.batchBlocked'
                  : actions.error) ??
                'tree.batchBlocked',
            )}
            {!failure && actions.draftLocation && (
              <>
                <br />
                <strong>
                  <bdi>{actions.draftLocation}</bdi>
                </strong>
              </>
            )}
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="button"
            type="button"
            disabled={saving}
            onClick={() => onClose(false)}
          >
            {t('project.cancel')}
          </button>
          <button className="button primary" disabled={!ready}>
            {saving ? t('project.saving') : heading}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
