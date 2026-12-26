import { createContext } from 'react';
import type { Project } from '@koxora/project';
import type { ProjectSummary } from '@koxora/persistence';
import type { LinkTarget, AssistantPlan } from '@koxora/editor-core';
import type { ProjectAccess } from './ai-project-scope';
export type AssistantTool = {
  id: string;
  label: string;
  run: () => void;
  disabled: boolean;
};
export type AssistantSave =
  | 'ai.applied'
  | 'ai.savedProjects'
  | 'ai.trashed'
  | 'ai.noChanges'
  | 'ai.conflict'
  | 'ai.stopped'
  | 'ai.partialSave';
export const NavigationContext = createContext<{
  projects: ProjectSummary[];
  assistant?: {
    settings: () => void;
    current: Project | null;
    tools: AssistantTool[];
    apply: (plan: AssistantPlan) => boolean;
    create: (project: Project, canCommit?: () => boolean) => Promise<boolean>;
    checkStep?: (
      projects: Project[],
      expected?: Map<string, string>,
    ) => Promise<Map<string, string>>;
    savePlans: (
      plans: AssistantPlan[],
      access: ProjectAccess,
      canCommit: () => boolean,
      reviewed?: boolean,
      progress?: (done: number, total: number) => void,
      committed?: (id: string, token: string) => void,
    ) => Promise<AssistantSave>;
    saveCopy: (project: Project) => Promise<boolean>;
  };
  busy: boolean;
  loadProject: (id: string) => Promise<Project>;
  follow: (
    target: Exclude<LinkTarget, { type: 'url' } | { type: 'page' }>,
  ) => void;
} | null>(null);
