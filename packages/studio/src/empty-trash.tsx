import { useState, useRef } from 'react';
import { Dialog, Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import type { TrashSnapshot } from '@koxora/persistence';

export interface EmptyTrashActions {
  prepare: () => Promise<TrashSnapshot[]>;
  remove: (confirmed: TrashSnapshot[]) => Promise<boolean>;
}
export function EmptyTrash({
  actions,
  locale,
  disabled,
}: {
  actions: EmptyTrashActions;
  locale: string;
  disabled: boolean;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const [confirmed, setConfirmed] = useState<TrashSnapshot[]>([]);
  const [failure, setFailure] = useState(false),
    [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function run() {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    setFailure(false);
    try {
      if (!confirmed.length) {
        const snapshots = await actions.prepare();
        if (!snapshots.length) setFailure(true);
        else setConfirmed(snapshots);
      } else if (await actions.remove(confirmed)) setConfirmed([]);
      else setFailure(true);
    } catch {
      setFailure(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="button compact empty-trash"
        disabled={disabled || busy}
        onClick={() => void run()}
      >
        <Icon name="trash" />
        {t('tree.emptyTrash')}
      </button>
      {failure && !confirmed.length && (
        <p role="alert">{t('project.error.conflict')}</p>
      )}
      {!!confirmed.length && (
        <Dialog
          title={t('tree.emptyTrash')}
          className="library-review"
          onCancel={() => {
            if (!pending.current) setConfirmed([]);
          }}
        >
          <p>{t('tree.emptyTrashWarning', { count: confirmed.length })}</p>
          <ul className="batch-review-list">
            {confirmed.map(({ title, id }) => (
              <li key={id}>
                <bdi>{title}</bdi> · {id.slice(-8)}
              </li>
            ))}
          </ul>
          {failure && <p role="alert">{t('project.error.storage')}</p>}
          <div className="dialog-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => setConfirmed([])}
            >
              {t('project.cancel')}
            </button>
            <button
              className="button navigator-confirm-purge"
              disabled={busy || disabled}
              onClick={() => void run()}
            >
              {t('tree.purge')}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
