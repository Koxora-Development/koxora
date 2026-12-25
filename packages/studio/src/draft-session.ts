import type { Project } from '@koxora/project';
import { createContext } from 'react';

// Pending editor writes belong to this particular opening of a project.
// A save may finish after the editor has switched pages or accepted new input.
export class DraftSession {
  readonly started = Date.now();
  readonly pending = new Set<() => void>();
  constructor(readonly version: number) {}

  capture() {
    const included = [...this.pending];
    return () => {
      for (const clear of included) if (this.pending.delete(clear)) clear();
    };
  }
}

export const DraftContext = createContext<{
  session: DraftSession;
  saved: Project | null;
} | null>(null);
