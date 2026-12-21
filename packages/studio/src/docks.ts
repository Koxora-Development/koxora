import { useCallback, useState, useLayoutEffect, useContext } from 'react';
import { LayoutContext, edgeNames, type Pane } from './workspace-layout';
export function useDocks(
  requested: Pane,
  open: boolean,
  canChat: boolean,
  chatOnly = false,
) {
  const control = useContext(LayoutContext)!;
  const { layout } = control;
  const [narrow, setNarrow] = useState(window.innerWidth < 1000);
  useLayoutEffect(() => {
    const shell = document.querySelector('.studio-shell')!;
    const sync = () =>
      setNarrow(shell.getAttribute('data-ui-narrow') === 'true');
    const observer = new MutationObserver(sync);
    observer.observe(shell, {
      attributes: true,
      attributeFilter: ['data-ui-narrow'],
    });
    sync();
    return () => observer.disconnect();
  }, []);
  const available = layout.order.filter(
    (name) =>
      (!chatOnly || name === 'chat') &&
      (name !== 'chat' || canChat) &&
      layout[name] !== 'hidden',
  );
  const groups = edgeNames.flatMap((edge) => {
    if (!open) return [];
    const tabs = available.filter((name) =>
      narrow ? edge === 'right' : layout[name] === edge,
    );
    if (!tabs.length) return [];
    const selected = tabs.includes(requested) ? requested : tabs[0];
    return [{ edge, tabs, selected }];
  });
  const visible = (name: Pane) => groups.some((g) => g.selected === name);
  function reveal(name: Pane) {
    if (layout[name] === 'hidden' && (name !== 'chat' || canChat))
      control.apply({ ...layout, [name]: 'right' });
  }
  return { groups, available, control, narrow, visible, reveal };
}

export function usePaneHost() {
  const [nodeHost] = useState(() => {
    const node = document.createElement('div');
    node.className = 'source-pane';
    return node;
  });
  const setHost = useCallback(
    (host: HTMLDivElement | null) => {
      if (host) host.appendChild(nodeHost);
      else nodeHost.remove();
    },
    [nodeHost],
  );
  return [nodeHost, setHost] as const;
}
