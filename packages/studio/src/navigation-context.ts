import { createContext } from 'react';
import type { Project } from '@koxora/project';
import type { ProjectSummary } from '@koxora/persistence';
import type { LinkTarget, AssistantPlan } from '@koxora/editor-core';
export const NavigationContext = createContext<{
  projects: ProjectSummary[];
  assistant?: {
    settings: () => void;
    current: Project | null;
    tools: { id: string; label: string; run: () => void; disabled: boolean }[];
    apply: (plan: AssistantPlan) => boolean;
    create: (project: Project) => Promise<boolean>;
    saveCopy: (project: Project) => Promise<boolean>;
  };
  busy: boolean;
  loadProject: (id: string) => Promise<Project>;
  follow: (
    target: Exclude<LinkTarget, { type: 'url' } | { type: 'page' }>,
  ) => void;
} | null>(null);
