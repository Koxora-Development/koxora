import { useEffect, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  BatchRecovery,
  type BatchReceipt,
  type ProjectRepository,
  type RecoveryItem,
} from '@koxora/persistence';
import { native } from './native-core';

export async function desktopRecovery() {
  if (!native) throw new Error();
  const status = await native.invoke<{ directory: string }>('storage_status');
  return BatchRecovery.forDirectory(localStorage, status.directory);
}

export function useBatchReceipts() {
  const [receipts, setReceipts] = useState<BatchReceipt[]>([]);
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!native) return;
    let active = true;
    async function read() {
      if (
        !Object.keys(localStorage).some((k) =>
          k.startsWith('koxora.ai-batch.v1.'),
        )
      ) {
        if (active) setReceipts([]);
        return;
      }
      const journal = await desktopRecovery();
      if (active) setReceipts(journal.list());
    }
    function changed(e: StorageEvent) {
      if (!e.key || e.key.startsWith('koxora.ai-batch.v1.'))
        refresh((n) => n + 1);
    }
    void read().catch(() => {
      if (active) setReceipts([]);
    });
    window.addEventListener('storage', changed);
    return () => {
      active = false;
      window.removeEventListener('storage', changed);
    };
  }, [version]);
  return { receipts, reload: () => refresh((n) => n + 1) };
}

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
  const [failed, setFailed] = useState(false);
  const items = current === snapshot?.receipt ? snapshot?.items : undefined;
  useEffect(() => {
    if (!current) return;
    let active = true;
    setFailed(false);
    setSnapshot(undefined);
    void desktopRecovery()
      .then((r) => r.inspect(repository, current.id))
      .then((rows) => {
        if (active) setSnapshot({ receipt: current, items: rows });
      })
      .catch(() => {
        if (active) setFailed(true);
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
      setFailed(true);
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
