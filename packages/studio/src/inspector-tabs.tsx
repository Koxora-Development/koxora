import {
  useCallback,
  useId,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { translate } from '@koxora/i18n';
import {
  edgeNames,
  edgeLabels,
  paneKeys,
  type Edge,
  type Pane,
} from './workspace-layout';
import { PanelDivider } from './panel-divider';
import './inspector-tabs.css';
export type InspectorPane = Pane;

import { useDocks } from './docks';
export function InspectorDocks({
  locale,
  docks,
  onSelect,
  dirty,
  propertyDirty,
  propertyRoot,
  onClose,
  onFinish,
  children,
  editor,
  chat,
}: {
  locale: string;
  docks: ReturnType<typeof useDocks>;
  dirty: boolean;
  propertyDirty?: boolean;
  propertyRoot?: RefObject<HTMLElement | null>;
  onSelect: (pane: Pane) => boolean;
  onClose: () => void;
  onFinish?: () => void;
  children?: ReactNode;
  editor?: (host: HTMLDivElement | null) => void;
  chat: (host: HTMLDivElement | null) => void;
}) {
  const base = useId();
  const { groups, control, narrow } = docks;
  const { layout, apply, revision } = control;
  const [drag, setDrag] = useState<Pane | null>(null);
  const [over, setOver] = useState<Edge | null>(null);
  function cancel() {
    setDrag(null);
    setOver(null);
  }
  function move(edge: Edge, target?: Pane) {
    if (!drag) return;
    if (target === drag) {
      cancel();
      return;
    }
    const order = layout.order.filter((item) => item !== drag);
    order.splice(target ? layout.order.indexOf(target) : order.length, 0, drag);
    apply({ ...layout, [drag]: edge, order });
    onSelect(drag);
    cancel();
  }
  const name = (key: Pane) => translate(locale, paneKeys[key]);
  return (
    <>
      {groups.map(({ edge, tabs, enabled, selected }) => {
        const id = base + '-' + edge;
        return (
          <aside
            key={edge}
            className="office-properties"
            data-dock={edge}
            ref={selected === 'properties' ? propertyRoot : undefined}
            aria-label={name(selected)}
            onKeyDownCapture={(event) => {
              if (
                (event.key === 'Escape' ||
                  (event.key === 'Enter' &&
                    (event.ctrlKey || event.metaKey))) &&
                !event.nativeEvent.isComposing &&
                event.target instanceof HTMLElement &&
                event.target.isContentEditable
              ) {
                event.preventDefault();
                event.stopPropagation();
                onFinish?.();
              }
            }}
          >
            <PanelDivider
              key={revision + '-' + edge}
              edge={edge}
              locale={locale}
              editor={selected !== 'properties'}
            />
            <header>
              <div
                role="tablist"
                aria-label={translate(locale, 'office.workbenchTools')}
                className="inspector-tabs"
              >
                {tabs.map((tab) => {
                  const index = enabled.indexOf(tab),
                    n = enabled.length;
                  const label = name(tab);
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      disabled={index < 0}
                      id={id + '-' + tab}
                      aria-selected={selected === tab}
                      aria-controls={id}
                      tabIndex={selected === tab ? 0 : -1}
                      title={
                        index < 0 ? translate(locale, 'ai.disabled') : label
                      }
                      data-pending={tab === 'editor' && dirty}
                      draggable={!narrow && !propertyDirty && index >= 0}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData(
                          'application/x-koxora-pane',
                          tab,
                        );
                        setDrag(tab);
                      }}
                      onDragOver={(event) => {
                        if (drag) event.preventDefault();
                      }}
                      onDrop={(event) => {
                        if (drag) {
                          event.preventDefault();
                          move(edge, tab);
                        }
                      }}
                      onDragEnd={cancel}
                      onClick={() => onSelect(tab)}
                      onKeyDown={(event) => {
                        const next =
                          event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? n - 1
                              : event.key === 'ArrowRight'
                                ? (index + 1) % n
                                : event.key === 'ArrowLeft'
                                  ? (index + n - 1) % n
                                  : -1;
                        if (next < 0) return;
                        event.preventDefault();
                        event.stopPropagation();
                        if (onSelect(enabled[next]))
                          document
                            .getElementById(id + '-' + enabled[next])
                            ?.focus();
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <button
                className="office-close"
                aria-label={translate(
                  locale,
                  !editor ? 'office.close' : 'office.hideProperties',
                )}
                disabled={dirty || propertyDirty}
                onClick={() => {
                  if (groups.length === 1) {
                    onClose();
                    return;
                  }
                  const next = { ...layout };
                  for (const tab of tabs) next[tab] = 'hidden';
                  apply(next);
                }}
              >
                ×
              </button>
            </header>
            <div
              className="inspector-body"
              role="tabpanel"
              id={id}
              aria-labelledby={id + '-' + selected}
            >
              {selected === 'properties' ? (
                children
              ) : (
                <div
                  key={selected}
                  className="source-pane"
                  ref={selected === 'editor' ? editor : chat}
                />
              )}
            </div>
          </aside>
        );
      })}
      {drag && (
        <div className="dock-targets">
          {edgeNames.map((edge) => (
            <div
              key={edge}
              data-edge={edge}
              data-over={edge === over}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setOver(edge);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                event.preventDefault();
                move(edge);
              }}
            >
              {translate(locale, edgeLabels[edge])}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// The library has no active page, so the same inspector offers only chat.
export function LibraryDock({
  locale,
  chat,
  onClose,
}: {
  locale: string;
  chat: (host: HTMLDivElement | null) => void;
  onClose: () => void;
}) {
  const docks = useDocks('chat', true, true, true);
  return (
    <InspectorDocks
      locale={locale}
      docks={docks}
      onSelect={() => true}
      dirty={false}
      onClose={onClose}
      chat={chat}
    />
  );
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
