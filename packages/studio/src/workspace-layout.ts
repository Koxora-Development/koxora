import { useState, createContext } from 'react';
import { type MessageKey } from '@koxora/i18n';

const storageKey = 'koxora.layout.v1';
export const bars = [
  'header',
  'menu',
  'quick',
  'title',
  'tools',
  'objects',
  'zoom',
  'pages',
] as const;
export const parts = ['scroll', 'document', 'tabs', 'rename', 'add'] as const;
type Bar = (typeof bars)[number];
// Keep the menu itself reachable. Objects has a separate panel toggle.
export const viewBars = [
  'header',
  'quick',
  'title',
  'tools',
  'zoom',
  'pages',
] as const;
type ViewBar = (typeof viewBars)[number];
type Part = (typeof parts)[number];
type Position = 'top' | 'bottom' | 'hidden';
export type Pane = 'properties' | 'editor' | 'chat';
export type Edge = 'left' | 'right' | 'top' | 'bottom';
export const paneKeys: Record<Pane, MessageKey> = {
  properties: 'office.properties',
  editor: 'source.editor',
  chat: 'source.chat',
};
export const paneNames: Pane[] = ['properties', 'editor', 'chat'];
export const edgeNames: Edge[] = ['left', 'right', 'top', 'bottom'];
export const edgeLabels: Record<Edge | 'hidden', MessageKey> = {
  left: 'align.left',
  right: 'align.right',
  top: 'panels.top',
  bottom: 'panels.bottom',
  hidden: 'panels.hidden',
};

export type WorkspaceLayout = Record<Bar, Position> &
  Record<Part, boolean> & {
    navigator: Edge | 'hidden';
    order: Pane[];
  } & Record<Pane, Edge | 'hidden'>;
const initial: WorkspaceLayout = {
  navigator: 'left',
  order: paneNames,
  properties: 'right',
  editor: 'right',
  chat: 'right',
  objects: 'top',
  header: 'top',
  menu: 'top',
  quick: 'top',
  title: 'top',
  tools: 'top',
  zoom: 'bottom',
  pages: 'bottom',
  document: true,
  scroll: true,
  tabs: true,
  rename: true,
  add: true,
};
export const positions: Position[] = ['top', 'bottom', 'hidden'];
export const labels: Record<Bar | Part, MessageKey> = {
  objects: 'format.objects',
  header: 'panels.header',
  menu: 'office.menu.label',
  quick: 'panels.quick',
  title: 'panels.title',
  tools: 'diagram.tools',
  zoom: 'panels.zoom',
  pages: 'panels.pages',
  document: 'tabs.document',
  scroll: 'panels.scroll',
  tabs: 'tabs.pages',
  rename: 'tabs.rename',
  add: 'tabs.addSheet',
};

export function readLayout(raw: string | null): WorkspaceLayout {
  const result = { ...initial };
  try {
    const value = raw && JSON.parse(raw);
    if (value && typeof value === 'object') {
      for (const key of bars)
        if (positions.includes(value[key])) result[key] = value[key];
      for (const key of parts)
        if (typeof value[key] === 'boolean') result[key] = value[key];
      if (edgeNames.includes(value.navigator) || value.navigator === 'hidden')
        result.navigator = value.navigator;
      for (const key of paneNames)
        if (edgeNames.includes(value[key]) || value[key] === 'hidden')
          result[key] = value[key];
      if (
        Array.isArray(value.order) &&
        value.order.length === 3 &&
        paneNames.every((key) => value.order.includes(key))
      )
        result.order = value.order;
    }
  } catch {
    return result;
  }
  return result;
}

export function useWorkspaceLayout() {
  const [layout, setLayout] = useState(() => {
    try {
      return readLayout(localStorage.getItem(storageKey));
    } catch {
      return { ...initial };
    }
  });
  // View switches only affect this window. Persist the original layout even
  // when another panel is moved while a toolbar is temporarily collapsed.
  const [collapsed, setCollapsed] = useState<ViewBar[]>([]);
  const displayed = { ...layout };
  for (const key of collapsed) displayed[key] = 'hidden';
  function toggleBar(key: ViewBar) {
    if (layout[key] === 'hidden') return;
    setCollapsed((old) =>
      old.includes(key) ? old.filter((item) => item !== key) : [...old, key],
    );
  }
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  function apply(next: WorkspaceLayout | null) {
    setCollapsed((old) =>
      old.filter((key) => next && next[key] === layout[key]),
    );
    setLayout(next ?? { ...initial });
    if (!next) setRevision((value) => value + 1);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else {
        localStorage.removeItem(storageKey);
        for (const panel of ['navigator', 'navigator-y', ...edgeNames])
          localStorage.removeItem('koxora.panel.v1.' + panel);
      }
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return { layout, displayed, toggleBar, revision, apply, failed };
}
export type LayoutControl = ReturnType<typeof useWorkspaceLayout>;
export const LayoutContext = createContext<LayoutControl | null>(null);
