import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@koxora/project';
import type { ProjectSummary } from '@koxora/persistence';
import {
  ASSISTANT_PAGE_LIMIT,
  assistantScope,
  type AssistantSelection,
} from '@koxora/editor-core';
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

// Never compile project content as a pattern or use prior chat history to
// expand a request. Match whole names, including non-Latin and accented text.
export function mentionedTitles(titles: string[], prompt: string) {
  const text = prompt.normalize().toLowerCase();
  // Walk complete code points, keeping UTF-16 offsets for indexOf. A trailing
  // regex anchor can miss a letter represented by a surrogate pair in V8.
  const starts = new Set<number>();
  const ends = new Set<number>();
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}_-]/gu)) {
    starts.add(match.index);
    ends.add(match.index + match[0].length);
  }
  return titles.filter((title) => {
    const name = title.trim().normalize().toLowerCase();
    if (!name) return false;
    for (
      let at = text.indexOf(name);
      at >= 0;
      at = text.indexOf(name, at + 1)
    ) {
      if (!ends.has(at) && !starts.has(at + name.length)) return true;
    }
    return false;
  });
}

export function useProjectScope(
  access: ProjectAccess | undefined,
  selection: AssistantSelection[],
  generation: number,
  prompt: string,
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
  const grant = useMemo(
    () => resolveGrant(access, selection, active, projects, loaded, generation),
    [access, selection, active, projects, loaded, generation],
  );
  // Only rebuild scenes when the set of named items changes. A keystroke
  // that does not change it must not re-evaluate tables or rerun layout.
  const focus =
    grant.titles && JSON.stringify(mentionedTitles(grant.titles, prompt));
  return useMemo(() => {
    if (grant.oversized) return { scope: false as const };
    if (!grant.targets?.length)
      return { scope: null, loading: grant.loading, failed: grant.failed };
    try {
      const titles = focus ? new Set<string>(JSON.parse(focus)) : undefined;
      return { scope: assistantScope(grant.targets, active, titles) };
    } catch {
      return { scope: false as const };
    }
  }, [grant, active, focus]);
}

function resolveGrant(
  access: ProjectAccess | undefined,
  selection: AssistantSelection[],
  active: Project | null | undefined,
  projects: ProjectSummary[] | undefined,
  loaded: Loaded | undefined,
  generation: number,
): {
  targets?: AssistantSelection[];
  titles?: string[];
  failed?: boolean;
  loading?: boolean;
  oversized?: boolean;
} {
  if (!access) return { targets: selection };
  const activeId = active?.manifest.projectId;
  const needsLoad = access.ids.some((id) => id !== activeId);
  if (!access.ids.length) return access.mode === 'all' ? {} : { failed: true };
  if (
    access.ids.some(
      (id) =>
        activeId !== id &&
        !projects?.some((p) => p.id === id && p.title !== null),
    )
  )
    return { failed: true };
  if (
    needsLoad &&
    (loaded?.access !== access ||
      loaded.directory !== projects ||
      loaded.activeId !== activeId ||
      loaded.generation !== generation)
  )
    return { loading: true };
  const targets: AssistantSelection[] = [];
  // Explicit project and page selections always send the full snapshot.
  const titles = access.mode === 'selected' ? undefined : new Set<string>();
  let pageCount = 0;
  for (const id of access.ids) {
    const project =
      activeId === id
        ? active
        : loaded?.projects?.find((p) => p.manifest.projectId === id);
    if (!project) return { failed: true };
    titles?.add(project.manifest.title);
    const pages = [];
    for (const doc of project.documents) {
      // Bound the list before matching titles on every keystroke.
      pageCount += doc.pages.length;
      if (pageCount > ASSISTANT_PAGE_LIMIT) return { oversized: true };
      titles?.add(doc.title);
      for (const page of doc.pages) {
        titles?.add(page.title);
        pages.push(page.id);
      }
    }
    targets.push({ project, pages });
  }
  return { targets, titles: titles && [...titles] };
}
