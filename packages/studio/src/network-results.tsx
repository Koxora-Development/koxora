import { useEffect, useRef, type ReactNode } from 'react';
import type { Translate } from './network-fields';

const pageSize = 6;

// The parent keeps the offset while the list is closed. Clamp it to the
// current draft when a port or cable no longer matches the saved filters.
export function NetworkResults<T>({
  t,
  kind,
  matches,
  offset,
  move,
  renderRow,
}: {
  t: Translate;
  kind: 'ports' | 'cables';
  matches: T[];
  offset: number;
  move: (offset: number) => void;
  renderRow: (row: T) => ReactNode;
}) {
  const ports = kind === 'ports';
  const results = useRef<HTMLOListElement>(null);
  const focusFirst = useRef(false);
  const count = matches.length;
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((count - 1) / pageSize)) * pageSize,
  );
  // A page turn can disable the focused button. Leave typing in the
  // search box undisturbed when filtering also resets the page.
  function turnPage(next: number) {
    focusFirst.current = true;
    move(next);
  }
  useEffect(() => {
    if (!focusFirst.current) return;
    results.current?.querySelector('button')?.focus();
    focusFirst.current = false;
  }, [start]);
  return (
    <>
      <div className="network-pages network-port-pages">
        <button
          type="button"
          className="button"
          hidden={count <= pageSize}
          disabled={!start}
          aria-label={t(
            ports ? 'network.previousPorts' : 'ribbon.previousConnections',
          )}
          onClick={() => turnPage(start - pageSize)}
        >
          ‹
        </button>
        <span role="status">
          {count
            ? t(
                ports
                  ? 'network.portOverviewResults'
                  : 'ribbon.connectionResults',
                {
                  start: start + 1,
                  end: Math.min(start + pageSize, count),
                  count,
                },
              )
            : t(ports ? 'network.portOverviewEmpty' : 'network.noCables')}
        </span>
        <button
          type="button"
          className="button"
          hidden={count <= pageSize}
          disabled={start + pageSize >= count}
          aria-label={t(ports ? 'network.nextPorts' : 'ribbon.nextConnections')}
          onClick={() => turnPage(start + pageSize)}
        >
          ›
        </button>
      </div>
      <ol ref={results}>
        {matches.slice(start, start + pageSize).map(renderRow)}
      </ol>
    </>
  );
}
