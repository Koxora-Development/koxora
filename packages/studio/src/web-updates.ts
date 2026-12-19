// Vite's production script owns registration. Follow that registration even
// when the page loads after updatefound, or another tab activates an update.
export function observeWebUpdates(
  workers: ServiceWorkerContainer,
  notify: (worker: ServiceWorker | null) => void,
) {
  const events = new AbortController();
  const { signal } = events;
  let registration: ServiceWorkerRegistration | undefined;
  let controller = workers.controller;
  let watching: ServiceWorker | null = null;
  let offered: ServiceWorker | null = null;
  let checking = false;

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
    if (offered !== previous) notify(offered);

    const installing = registration?.installing ?? waiting ?? null;
    if (installing !== watching) {
      watching?.removeEventListener('statechange', scan);
      watching = installing;
      watching?.addEventListener('statechange', scan);
    }
  }

  async function check() {
    if (document.hidden) return;
    scan();
    if (
      !registration ||
      !navigator.onLine ||
      checking ||
      registration.installing ||
      registration.waiting
    )
      return;
    checking = true;
    try {
      await registration.update();
    } catch {
      // Connectivity and browser policy can change while Studio is open.
    } finally {
      checking = false;
    }
  }

  workers.addEventListener('controllerchange', scan, { signal });
  void workers.ready.then(
    (ready) => {
      if (signal.aborted) return;
      registration = ready;
      ready.addEventListener('updatefound', scan, { signal });
      scan();
    },
    () => {
      // A blocked service worker must not prevent local editing.
    },
  );
  document.addEventListener('visibilitychange', check, { signal });
  window.addEventListener('online', check, { signal });
  const timer = window.setInterval(check, 60 * 60 * 1000);
  return () => {
    events.abort();
    watching?.removeEventListener('statechange', scan);
    window.clearInterval(timer);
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
