import { useEffect, useState } from 'react';
import type { MessageKey } from '@koxora/i18n';
import type { Invoke } from '@koxora/persistence';

type Status = {
  available: boolean;
  canRegister?: boolean;
  registered: boolean;
  path: string | null;
  refreshNeeded: boolean;
};

function failure(error: unknown): MessageKey {
  if (error === 'integrationBusy') return 'integration.busy';
  if (error === 'integrationPython') return 'integration.python';
  return 'integration.failed';
}

export function useAppImageIntegration(invoke: Invoke | undefined) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    if (!invoke) return;
    let active = true;
    // Strict Mode can immediately replay the effect. Avoid competing for the native lock.
    queueMicrotask(() => {
      if (!active) return;
      void invoke<Status>('appimage_integration', { action: 'status' })
        .then((value) => {
          if (active) setStatus(value);
        })
        .catch((error) => {
          if (active) setError(failure(error));
        });
    });
    return () => {
      active = false;
    };
  }, [invoke]);

  async function change(action: 'status' | 'register' | 'remove') {
    if (!invoke) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await invoke<Status>('appimage_integration', { action }));
    } catch (error) {
      setError(failure(error));
      if (action !== 'status') {
        try {
          setStatus(
            await invoke<Status>('appimage_integration', { action: 'status' }),
          );
        } catch {
          /* Preserve the last readable status. */
        }
      }
    } finally {
      setBusy(false);
    }
  }

  // An unavailable runtime has no settings. A failed check still needs a retry.
  if (!invoke || (!status?.available && !error && !busy)) return null;
  return { status, busy, error, change };
}
