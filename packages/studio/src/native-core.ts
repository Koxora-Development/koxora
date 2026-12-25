import type { Invoke } from '@koxora/persistence';

export const native = (
  window as unknown as {
    __TAURI__?: {
      core: {
        invoke: Invoke;
        Channel?: new <T>(onmessage: (value: T) => void) => {
          onmessage: (value: T) => void;
        };
      };
    };
  }
).__TAURI__?.core;
