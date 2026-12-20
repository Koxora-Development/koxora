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
  'status',
  'pages',
] as const;
export const parts = ['scroll', 'document', 'tabs', 'rename', 'add'] as const;
type Bar = (typeof bars)[number];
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
  status: 'bottom',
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
  status: 'panels.status',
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
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  function apply(next: WorkspaceLayout | null) {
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
  return { layout, revision, apply, failed };
}
export type LayoutControl = ReturnType<typeof useWorkspaceLayout>;
export const LayoutContext = createContext<LayoutControl | null>(null);
