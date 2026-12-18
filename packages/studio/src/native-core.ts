import type { Invoke } from '@koxora/persistence';

export const native = (
  window as unknown as { __TAURI__?: { core: { invoke: Invoke } } }
).__TAURI__?.core;
