import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@koxora/project';
import type { ProjectSummary } from '@koxora/persistence';
import { assistantScope, type AssistantSelection } from '@koxora/editor-core';
import { NavigationContext } from './navigation-context';

export type ProjectAccess = {
  mode: 'current' | 'selected' | 'all';
  ids: string[];
};

// Only add the output of this model in this session. A broader library
// refresh must not silently grant access to imports or restored projects.
export function includeCreatedProject(
  current: ProjectAccess | undefined,
  issued: ProjectAccess | undefined,
  created: string | undefined,
) {
  if (!created || current?.mode !== 'all' || current !== issued) return {};
  if (current.ids.length >= 16)
    return { access: undefined, error: 'ai.accessChanged' as const };
  return { access: { ...current, ids: [...current.ids, created] } };
}

// Keep the navigator's local identifiers out of the model's page aliases.
// Include already loaded snapshots, even if a refresh renamed a stored project.
export function localNames(
  siblings: readonly { id: string; title: string | null }[],
  loaded: readonly Project[] = [],
) {
  const names = new Map<string, string>();
  for (const { id, title } of siblings)
    if (title !== null) names.set(id, title);
  for (const { manifest } of loaded)
    names.set(manifest.projectId, manifest.title);

  const duplicates = new Map<string, string[]>();
  for (const [id, title] of names) {
    const group = duplicates.get(title);
    if (group) group.push(id);
    else duplicates.set(title, [id]);
  }
  const suffix = new Map<string, string>();
  for (const ids of duplicates.values()) {
    if (ids.length < 2) continue;
    const short = new Set(ids.map((id) => id.slice(-8))).size === ids.length;
    for (const id of ids) suffix.set(id, ' · ' + (short ? id.slice(-8) : id));
  }
  return (id: string, title = names.get(id) ?? '') =>
    title + (suffix.get(id) ?? '');
}

type Loaded = {
  access: ProjectAccess;
  activeId?: string;
  generation: number;
  directory: ProjectSummary[] | undefined;
  projects: Project[] | null;
};

export function useProjectScope(
  access: ProjectAccess | undefined,
  selection: AssistantSelection[],
  generation: number,
) {
  const navigation = useContext(NavigationContext);
  const active = navigation?.assistant?.current;
  const activeId = active?.manifest.projectId;
  const projects = navigation?.projects;
  const [loaded, setLoaded] = useState<Loaded>();
  // The host recreates navigation callbacks while typing. Load inactive
  // projects once per request, and always use the live active snapshot.
  const load = useRef(navigation?.loadProject);
  useEffect(() => {
    load.current = navigation?.loadProject;
  }, [navigation]);
  const needsLoad = access?.ids.some((id) => id !== activeId);
  useEffect(() => {
    const read = load.current;
    if (!access || !read || !needsLoad) {
      setLoaded(undefined);
      return;
    }
    let disposed = false;
    const readProjects = async () => {
      const result: Project[] = [];
      for (const id of access.ids) {
        if (disposed || id === activeId) continue;
        const project = await read(id);
        if (project.manifest.projectId !== id) throw new Error();
        result.push(project);
      }
      return result;
    };
    const finish = (result: Project[] | null) => {
      if (!disposed)
        setLoaded({
          access,
          activeId,
          generation,
          projects: result,
          directory: projects,
        });
    };
    void readProjects().then(finish, () => finish(null));
    return () => {
      disposed = true;
    };
  }, [access, activeId, generation, needsLoad, projects]);
  return useMemo(
    () => buildScope(access, selection, active, projects, loaded, generation),
    [access, selection, active, projects, loaded, generation],
  );
}

function buildScope(
  access: ProjectAccess | undefined,
  selection: AssistantSelection[],
  active: Project | null | undefined,
  projects: ProjectSummary[] | undefined,
  loaded: Loaded | undefined,
  generation: number,
) {
  const activeId = active?.manifest.projectId;
  const needsLoad = access?.ids.some((id) => id !== activeId);

  try {
    if (!access)
      return {
        scope: selection.length ? assistantScope(selection, active) : null,
      };
    if (access.mode === 'all' && !access.ids.length) return { scope: null };
    if (
      access.ids.some(
        (id) =>
          activeId !== id &&
          !projects?.some((p) => p.id === id && p.title !== null),
      )
    )
      return { scope: null, failed: true };
    if (
      needsLoad &&
      (loaded?.access !== access ||
        loaded.directory !== projects ||
        loaded.activeId !== activeId ||
        loaded.generation !== generation)
    )
      return { scope: null, loading: true };
    const targets: AssistantSelection[] = [];
    for (const id of access.ids) {
      const project =
        activeId === id
          ? active
          : loaded?.projects?.find((p) => p.manifest.projectId === id);
      if (!project) return { scope: null, failed: true };
      targets.push({
        project,
        pages: project.documents.flatMap((doc) =>
          doc.pages.map((page) => page.id),
        ),
      });
    }
    return { scope: assistantScope(targets, active) };
  } catch {
    return { scope: false as const };
  }
}
