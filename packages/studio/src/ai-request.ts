import type { KeyboardEvent } from 'react';
import type { Invoke } from '@koxora/persistence';

// Stop locally even if the native bridge is slow. Settling the same promise
// once also keeps late replies and errors out of a subsequent request.
export function aiRequest<T>(
  bridge: { invoke: Invoke },
  command: 'ai_chat' | 'ai_models' | 'ai_test',
  args: Record<string, unknown>,
) {
  const requestId = crypto.randomUUID();
  const controller = new AbortController();
  const result = new Promise<T>((resolve, reject) => {
    controller.signal.addEventListener('abort', () => reject('cancelled'), {
      once: true,
    });
    bridge.invoke<T>(command, { ...args, requestId }).then(resolve, reject);
  });
  return {
    result,
    stop() {
      if (controller.signal.aborted) return;
      controller.abort();
      void bridge.invoke('ai_cancel', { requestId }).catch(() => {
        // The reply is already discarded even if the transport has gone away.
      });
    },
  };
}

// The same control changes from Stop to Send as soon as the draft returns.
export function preventRepeatedRequest(
  event: KeyboardEvent<HTMLButtonElement>,
) {
  if (event.repeat && (event.key === 'Enter' || event.key === ' '))
    event.preventDefault();
}
