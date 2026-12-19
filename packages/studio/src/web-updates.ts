export type CheckResult =
  'checking' | 'latest' | 'offline' | 'checkError' | 'webError';

// The active worker answers from its own build, even offline. Never replay a
// reload request on startup. A stale shell needs fresh consent.
export function checkShell(worker: ServiceWorker, signal: AbortSignal) {
  return new Promise<'current' | 'stale' | 'unknown'>((resolve) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => finish('unknown'), 5000);
    function finish(matches: 'current' | 'stale' | 'unknown') {
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      channel.port1.close();
      resolve(matches);
    }
    const cancel = () => finish('unknown');
    signal.addEventListener('abort', cancel, { once: true });
    channel.port1.onmessage = ({ data }) => {
      const current = document
        .querySelector<HTMLScriptElement>('script[type="module"][src]')
        ?.getAttribute('src');
      finish(
        !current || typeof data !== 'string' || !data.startsWith('/assets/')
          ? 'unknown'
          : data === current
            ? 'current'
            : 'stale',
      );
    };
    try {
      worker.postMessage({ type: 'KOXORA_ENTRY' }, [channel.port2]);
    } catch {
      finish('unknown');
    }
  });
}

// Vite's production script owns registration. Follow that registration even
// when the page loads after updatefound, or another tab activates an update.
export function observeWebUpdates(
  workers: ServiceWorkerContainer,
  notify: (worker: ServiceWorker | null) => void,
  status?: (result: CheckResult) => void,
  onManual?: (check: () => void) => void,
) {
  const events = new AbortController();
  const { signal } = events;
  let registration: ServiceWorkerRegistration | undefined;
  let controller = workers.controller;
  let watching: ServiceWorker | null = null;
  let offered: ServiceWorker | null = null;
  let checking = false;
  let manual = false;
  let timeout: number | undefined;
  let attempt = 0;

  function report(result: CheckResult) {
    window.clearTimeout(timeout);
    if (manual && !signal.aborted) status?.(result);
    manual = false;
  }

  function scan() {
    const next = workers.controller;
    const previous = offered;
    // The first clients.claim() gives an uncontrolled page its initial worker.
    if (controller && next && controller !== next) offered = next;
    controller = next;
    if (offered?.state === 'redundant') offered = null;
    const waiting = registration?.waiting;
    if (registration?.active && waiting?.state === 'installed')
      offered = waiting;
    if (offered !== previous || (manual && offered)) {
      if (offered) {
        window.clearTimeout(timeout);
        manual = false;
      }
      notify(offered);
    }
    if (
      watching?.state === 'redundant' &&
      !offered &&
      !registration?.installing
    )
      report('checkError');

    const installing = registration?.installing ?? waiting ?? null;
    if (installing !== watching) {
      watching?.removeEventListener('statechange', scan);
      watching = installing;
      watching?.addEventListener('statechange', scan);
    }
  }

  function offerActive(active: ServiceWorker) {
    offered = active;
    window.clearTimeout(timeout);
    manual = false;
    notify(active);
  }

  async function check() {
    if (signal.aborted || (document.hidden && !manual)) return;
    scan();
    if (
      offered ||
      !registration ||
      checking ||
      registration.installing ||
      registration.waiting
    )
      return;
    if (!navigator.onLine) return report('offline');
    const current = ++attempt;
    checking = true;
    try {
      await registration.update();
      if (signal.aborted || current !== attempt) return;
      scan();
      if (!manual || offered || registration.installing || registration.waiting)
        return;
      const active = workers.controller;
      const verified = active && (await checkShell(active, signal));
      if (signal.aborted || current !== attempt) return;
      if (
        verified === 'stale' &&
        !offered &&
        workers.controller === active &&
        active
      )
        return offerActive(active);
      if (!offered && !registration.installing && !registration.waiting)
        report(
          verified === 'current' && active === workers.controller
            ? 'latest'
            : 'checkError',
        );
    } catch {
      if (current === attempt)
        report(navigator.onLine ? 'checkError' : 'offline');
    } finally {
      if (current === attempt) checking = false;
    }
  }

  onManual?.(() => {
    manual = true;
    status?.('checking');
    window.clearTimeout(timeout);
    timeout = window.setTimeout(() => {
      attempt++;
      checking = false;
      report('checkError');
    }, 20_000);
    if (!navigator.onLine && !registration) report('offline');
    else void check();
  });

  workers.addEventListener('controllerchange', scan, { signal });
  void workers.ready.then(
    (ready) => {
      if (signal.aborted) return;
      registration = ready;
      ready.addEventListener('updatefound', scan, { signal });
      scan();
      void check();
      const active = workers.controller;
      if (status && active && !offered)
        void checkShell(active, signal).then((matches) => {
          if (
            matches !== 'current' &&
            !signal.aborted &&
            workers.controller === active &&
            !offered &&
            !manual
          )
            if (matches === 'stale') offerActive(active);
            else status('webError');
        });
    },
    () => {
      report('checkError');
    },
  );
  document.addEventListener('visibilitychange', check, { signal });
  window.addEventListener('online', check, { signal });
  const timer = window.setInterval(check, 60 * 60 * 1000);
  return () => {
    events.abort();
    watching?.removeEventListener('statechange', scan);
    window.clearInterval(timer);
    window.clearTimeout(timeout);
  };
}

export type Activation = 'ready' | 'interrupted' | 'error';

// Consent belongs to one worker and one tab. A late activation, even of the
// requested worker, cannot reload the page after the user resumes work.
export function activateWebUpdate(
  workers: ServiceWorkerContainer,
  worker: ServiceWorker,
  finish: (result: Activation) => void,
) {
  const events = new AbortController();
  const { signal } = events;
  const timer = window.setTimeout(() => complete('error'), 15_000);
  function stop() {
    events.abort();
    window.clearTimeout(timer);
  }
  function complete(result: Activation) {
    stop();
    finish(result);
  }
  function progress() {
    if (worker.state === 'redundant') complete('error');
    else if (workers.controller === worker && worker.state === 'activated')
      complete('ready');
  }
  const interrupt = () => complete('interrupted');
  for (const event of [
    'pointerdown',
    'keydown',
    'input',
    'drop',
    'wheel',
    'visibilitychange',
  ])
    document.addEventListener(event, interrupt, { capture: true, signal });
  window.addEventListener('blur', interrupt, { signal });
  workers.addEventListener(
    'controllerchange',
    () => (workers.controller === worker ? progress() : interrupt()),
    { signal },
  );
  worker.addEventListener('statechange', progress, { signal });
  if (worker.state === 'installed') {
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      complete('error');
    }
  } else progress();
  return stop;
}
