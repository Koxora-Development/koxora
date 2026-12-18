import { useCallback, useEffect, useRef, useState } from 'react';
import type { Invoke } from '@koxora/persistence';

export type UpdateStatus = {
  mode: 'direct' | 'apt' | 'flatpak' | 'unconfigured';
  version: string;
};

type UpdateState =
  | { phase: 'idle' | 'checking' | 'latest' | 'checkError' }
  | {
      phase:
        | 'available'
        | 'installing'
        | 'saveError'
        | 'installError'
        | 'restarting';
      version: string;
    };

// Reading local package information is independent of the optional network check.
export function useDesktopUpdateStatus(invoke: Invoke | undefined) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    if (!invoke) return;
    let active = true;
    void invoke<UpdateStatus | null>('desktop_update_status')
      .then((value) => {
        if (
          active &&
          value &&
          typeof value.version === 'string' &&
          (value.mode === 'direct' ||
            value.mode === 'apt' ||
            value.mode === 'flatpak' ||
            value.mode === 'unconfigured')
        )
          setStatus(value);
      })
      .catch(() => {
        // Desktop integrations without this command omit update settings.
      });
    return () => {
      active = false;
    };
  }, [invoke]);

  return status;
}

export function useDesktopUpdates(
  invoke: Invoke | undefined,
  checkForUpdatesOnStartup: boolean,
  status: UpdateStatus | null,
) {
  const [checkAtStartup] = useState(checkForUpdatesOnStartup);
  const [state, setState] = useState<UpdateState>({ phase: 'idle' });
  const locked = useRef(false);

  const check = useCallback(
    async (startup = false) => {
      if (!invoke || status?.mode !== 'direct' || locked.current) return;
      locked.current = true;
      setState({ phase: 'checking' });
      try {
        const update = await invoke<{ version: string } | null>(
          'desktop_update_check',
        );
        if (update) setState({ phase: 'available', version: update.version });
        else setState({ phase: startup ? 'idle' : 'latest' });
      } catch {
        setState({ phase: startup ? 'idle' : 'checkError' });
      } finally {
        locked.current = false;
      }
    },
    [invoke, status?.mode],
  );

  useEffect(() => {
    if (!checkAtStartup || status?.mode !== 'direct') return;
    const timer = window.setTimeout(() => void check(true), 0);
    return () => window.clearTimeout(timer);
  }, [check, checkAtStartup, status?.mode]);

  async function install(
    preserveAndRun: (action: () => Promise<void>) => Promise<boolean>,
  ) {
    if (
      !invoke ||
      status?.mode !== 'direct' ||
      locked.current ||
      (state.phase !== 'available' &&
        state.phase !== 'installError' &&
        state.phase !== 'saveError')
    )
      return;
    const { version } = state;
    locked.current = true;
    setState({ phase: 'installing', version });
    let installed = false;
    try {
      const preserved = await preserveAndRun(async () => {
        try {
          await invoke('desktop_update_install', { version });
          installed = true;
        } catch {
          // Keep the updater failure separate from the project's save state.
        }
      });
      setState({
        phase: installed
          ? 'restarting'
          : preserved
            ? 'installError'
            : 'saveError',
        version,
      });
    } finally {
      if (!installed) locked.current = false;
    }
  }

  return { status, state, check, install };
}
