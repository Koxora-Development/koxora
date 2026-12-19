import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activateWebUpdate, observeWebUpdates } from './web-updates';

const worker = (state: ServiceWorkerState) =>
  Object.assign(new EventTarget(), {
    state,
    postMessage: vi.fn(),
  }) as unknown as ServiceWorker;

function session(controller: ServiceWorker | null, waiting?: ServiceWorker) {
  const registration = Object.assign(new EventTarget(), {
    active: controller,
    waiting: waiting ?? null,
    installing: null as ServiceWorker | null,
    update: vi.fn().mockResolvedValue(undefined),
  });
  const workers = Object.assign(new EventTarget(), {
    controller,
    ready: Promise.resolve(registration),
  }) as unknown as ServiceWorkerContainer;
  function control(next: ServiceWorker) {
    Object.assign(workers, { controller: next });
    workers.dispatchEvent(new Event('controllerchange'));
  }
  return { workers, registration, control };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      setInterval,
      clearInterval,
      setTimeout,
      clearTimeout,
    }),
  );
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { hidden: false }),
  );
  vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('web update discovery', () => {
  it('ignores the first claim, then offers only a finished installation', async () => {
    const { workers, registration, control } = session(null);
    const notify = vi.fn();
    const stop = observeWebUpdates(workers, notify);
    registration.active = worker('activated');
    await workers.ready;
    control(registration.active);
    const next = worker('installing');
    registration.installing = next;
    registration.dispatchEvent(new Event('updatefound'));
    expect(notify).not.toHaveBeenCalled();

    registration.installing = null;
    registration.waiting = next;
    Object.assign(next, { state: 'installed' });
    next.dispatchEvent(new Event('statechange'));
    expect(notify).toHaveBeenCalledExactlyOnceWith(next);
    expect(next.postMessage).not.toHaveBeenCalled();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('discovers a waiting update on return and retains Later across activation in another tab', async () => {
    const next = worker('installed');
    const { workers, registration, control } = session(
      worker('activated'),
      next,
    );
    const notify = vi.fn();
    const stop = observeWebUpdates(workers, notify);
    await workers.ready;
    expect(notify).toHaveBeenCalledExactlyOnceWith(next);
    registration.waiting = null;
    Object.assign(next, { state: 'activated' });
    control(next);
    expect(notify).toHaveBeenCalledTimes(1);

    const newer = worker('activated');
    control(newer);
    expect(notify).toHaveBeenLastCalledWith(newer);
    stop();
    control(worker('activated'));
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('checks on return or reconnection, skips hidden and offline checks and recovers after failure', async () => {
    const { workers, registration } = session(worker('activated'));
    const stop = observeWebUpdates(workers, vi.fn());
    await workers.ready;
    Object.assign(document, { hidden: true });
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    Object.assign(navigator, { onLine: false });
    Object.assign(document, { hidden: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(registration.update).not.toHaveBeenCalled();
    registration.update.mockRejectedValueOnce(new Error('offline'));
    Object.assign(navigator, { onLine: true });
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(registration.update).toHaveBeenCalledTimes(2);
    stop();
  });

  it('stops cleanly even if the registration has not yet resolved', async () => {
    const { workers } = session(worker('activated'), worker('installed'));
    const notify = vi.fn();
    observeWebUpdates(workers, notify)();
    await workers.ready;
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('user-approved web activation', () => {
  it('waits for control and activation of the requested worker exactly once', () => {
    const { workers, control } = session(worker('activated'));
    const next = worker('installed');
    const finish = vi.fn();
    activateWebUpdate(workers, next, finish);
    expect(next.postMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'SKIP_WAITING',
    });
    Object.assign(next, { state: 'activating' });
    control(next);
    expect(finish).not.toHaveBeenCalled();
    Object.assign(next, { state: 'activated' });
    next.dispatchEvent(new Event('statechange'));
    control(next);
    vi.runAllTimers();
    expect(finish).toHaveBeenCalledExactlyOnceWith('ready');
  });

  it('does not transfer consent to an unexpected controller', () => {
    const { workers, control } = session(worker('activated'));
    const next = worker('installed');
    const finish = vi.fn();
    activateWebUpdate(workers, next, finish);
    control(worker('activated'));
    Object.assign(next, { state: 'activated' });
    control(next);
    expect(finish).toHaveBeenCalledExactlyOnceWith('interrupted');
  });

  it.each([
    'input',
    'keydown',
    'pointerdown',
    'visibilitychange',
    'wheel',
    'drop',
  ])('cancels the reload if %s happens before activation', (event) => {
    const { workers, control } = session(worker('activated'));
    const next = worker('installed');
    const finish = vi.fn();
    activateWebUpdate(workers, next, finish);
    document.dispatchEvent(new Event(event));
    Object.assign(next, { state: 'activated' });
    control(next);
    vi.runAllTimers();
    expect(finish).toHaveBeenCalledExactlyOnceWith('interrupted');
    const retry = vi.fn();
    activateWebUpdate(workers, next, retry);
    expect(retry).toHaveBeenCalledExactlyOnceWith('ready');
    expect(next.postMessage).toHaveBeenCalledTimes(1);
  });

  it('handles a failed message and a timeout without acting on a late claim', () => {
    const { workers, control } = session(worker('activated'));
    const next = worker('installed');
    vi.mocked(next.postMessage).mockImplementationOnce(() => {
      throw new Error('failed');
    });
    const finish = vi.fn();
    activateWebUpdate(workers, next, finish);
    expect(finish).toHaveBeenCalledExactlyOnceWith('error');
    activateWebUpdate(workers, next, finish);
    vi.runAllTimers();
    Object.assign(next, { state: 'activated' });
    control(next);
    expect(finish.mock.calls).toEqual([['error'], ['error']]);
  });
});
