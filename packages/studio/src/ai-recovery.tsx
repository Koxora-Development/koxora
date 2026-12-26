import { useEffect, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  type BatchReceipt,
  type ProjectRepository,
  type RecoveryItem,
} from '@koxora/persistence';
import { desktopRecovery } from './ai-receipts';
export function AiRecoveryDialog({
  locale,
  receipts,
  repository,
  restore,
  close,
  reload,
}: {
  locale: string;
  receipts: BatchReceipt[];
  repository: ProjectRepository;
  restore: (receipt: BatchReceipt, ids: string[]) => Promise<boolean>;
  close: () => void;
  reload: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [selected, select] = useState<string>();
  const current =
    receipts.find((r) => r.id === selected) ??
    receipts.find((r) => !r.completed) ??
    receipts[0];
  const [snapshot, setSnapshot] = useState<{
    receipt: BatchReceipt;
    items: RecoveryItem[];
  }>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<BatchReceipt>();
  const failed = !!current && failure === current;
  const items = current === snapshot?.receipt ? snapshot?.items : undefined;
  useEffect(() => {
    if (!current) return;
    let active = true;
    void desktopRecovery()
      .then((r) => r.inspect(repository, current.id))
      .then((rows) => {
        if (active) {
          setFailure(undefined);
          setSnapshot({ receipt: current, items: rows });
        }
      })
      .catch(() => {
        if (active) setFailure(current);
      });
    return () => {
      active = false;
    };
  }, [current, repository]);
  const approved =
    items?.filter((i) => i.state === 'available').map((i) => i.id) ?? [];
  async function act(remove: boolean) {
    if (busy || !current) return;
    setBusy(true);
    try {
      if (remove) (await desktopRecovery()).forget(current.id);
      else if (!(await restore(current, approved))) throw new Error();
      reload();
      close();
    } catch {
      setFailure(current);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={t('ai.recovery')}
      onCancel={() => {
        if (!busy) close();
      }}
      className="ai-recovery"
    >
      <p>{t('ai.recoveryHelp')}</p>
      <select
        aria-label={t('ai.recovery')}
        value={current?.id ?? ''}
        disabled={busy}
        onChange={(e) => select(e.currentTarget.value)}
      >
        {receipts.map((r) => (
          <option key={r.id} value={r.id}>
            {new Date(r.time).toLocaleString(locale)} · {r.targets.length}{' '}
            {!r.completed ? ' · ' + t('ai.uncertain') : ''}
          </option>
        ))}
      </select>
      {!items && !failed && current && (
        <p role="status">{t('operation.loading')}</p>
      )}
      <ul>
        {items?.map((row) => (
          <li key={row.id}>
            <bdi>{row.title ?? t('project.unreadable')}</bdi> ·{' '}
            {t(('ai.receipt.' + row.state) as MessageKey)}
          </li>
        ))}
      </ul>
      {failed && <p role="alert">{t('ai.conflict')}</p>}
      <div className="dialog-actions">
        <button
          className="button"
          type="button"
          disabled={busy || !current}
          onClick={() => void act(true)}
        >
          {t('ai.forgetReceipt')}
        </button>
        <button
          className="button"
          type="button"
          disabled={busy}
          onClick={close}
        >
          {t('project.cancel')}
        </button>
        <button
          className="button primary"
          type="button"
          disabled={!approved.length || busy || failed}
          onClick={() => void act(false)}
        >
          {t('project.recover')} ({approved.length})
        </button>
      </div>
    </Dialog>
  );
}
