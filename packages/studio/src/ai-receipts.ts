import { useEffect, useState } from 'react';
import { BatchRecovery, type BatchReceipt } from '@koxora/persistence';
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
