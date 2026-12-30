import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import {
  MAX_NETWORK_PORTS,
  type LinkDetails,
  type NetworkPort,
} from '@koxora/project';
import { LinkFields, type Translate } from './network-fields';
import { shortCableName } from './network-targets';
import {
  change,
  portSearchKey,
  portSeries,
  type PortDraft,
} from './network-drafts';

function PortSeriesDialog({
  t,
  device,
  ports,
  insert,
  close,
}: {
  t: Translate;
  device: string;
  ports: NetworkPort[];
  insert: (drafts: PortDraft[]) => void;
  close: () => void;
}) {
  const available = MAX_NETWORK_PORTS - ports.length;
  const [first, setFirst] = useState('LAN 01');
  const [mapping, setMapping] = useState('');
  const [count, setCount] = useState(String(Math.min(24, available)));
  const [link, setLink] = useState<LinkDetails>({});
  const result = portSeries(ports, first, mapping, count, link);
  const preview = result.ports;
  return (
    <Dialog
      title={t('network.series')}
      className="network-dialog network-properties network-series"
      onCancel={close}
    >
      <strong>
        <bdi>{device}</bdi>
      </strong>
      <p>{t('network.seriesHelp')}</p>
      <div className="network-grid">
        <label>
          {t('network.seriesFirst')}
          <input
            value={first}
            maxLength={80}
            onChange={(e) => setFirst(e.currentTarget.value)}
          />
        </label>
        <label>
          {t('network.seriesCount')}
          <input
            inputMode="numeric"
            maxLength={16}
            value={count}
            onChange={(e) => setCount(e.currentTarget.value)}
          />
        </label>
        <label>
          {t('network.seriesMapping')}
          <input
            placeholder="PP-A-101"
            maxLength={80}
            value={mapping}
            onChange={(e) => setMapping(e.currentTarget.value)}
          />
        </label>
        <LinkFields t={t} value={link} update={setLink} />
      </div>
      <div className="network-series-preview" role="status" aria-atomic="true">
        {preview ? (
          <>
            <strong>
              {t('network.ports')} · {preview.length}
            </strong>
            <ol>
              {preview.map(({ name, patch }, i) =>
                i < 2 || i === preview.length - 1 ? (
                  <li key={i}>
                    <bdi>{name}</bdi>
                    {patch && (
                      <>
                        <span aria-hidden="true">→</span>
                        <bdi>{patch}</bdi>
                      </>
                    )}
                  </li>
                ) : i === 2 ? (
                  <li key={i}>…</li>
                ) : null,
              )}
            </ol>
          </>
        ) : (
          <span>
            {t(result.error, { max: available })}
            {result.name && (
              <>
                {' '}
                · <bdi>{result.name}</bdi>
              </>
            )}
          </span>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={close}>
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!preview}
          onClick={() => preview && insert(preview)}
        >
          {t('network.seriesInsert')}
        </button>
      </div>
    </Dialog>
  );
}

const pageSize = 8;
export function NetworkPorts({
  t,
  initialPort,
  device,
  invalid,
  ports,
  used,
  update,
}: {
  t: Translate;
  initialPort?: string;
  device: string;
  invalid?: Set<string>;
  ports: NetworkPort[];
  used: Map<string, string[]>;
  update: (ports: NetworkPort[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [query, search] = useState('');
  const [selected, select] = useState(initialPort ?? '');
  const [offset, setOffset] = useState(() => {
    const index = initialPort
      ? ports.findIndex((port) => port.id === initialPort)
      : 0;
    return Math.max(0, Math.floor(index / pageSize)) * pageSize;
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const focus = useRef<'list' | 'name' | null>(initialPort ? 'name' : null);
  const compact = ports.length > 4;
  const full = ports.length >= MAX_NETWORK_PORTS;
  const term = portSearchKey(query.trim());
  const matches = term
    ? ports.filter((port) =>
        [port.name, port.patch, ...(used.get(port.id) ?? [])].some(
          (field) => field && portSearchKey(field).includes(term),
        ),
      )
    : ports;
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((matches.length - 1) / pageSize)) * pageSize,
  );
  const rows = matches.slice(start, start + pageSize);
  // Keep the editor mounted during a rename, independently of live results.
  const shown = compact ? ports.filter((p) => p.id === selected) : ports;
  useEffect(() => {
    if (!focus.current) return;
    if (focus.current === 'list') heading.current?.focus();
    else field.current?.focus();
    focus.current = null;
  }, [ports, selected]);
  function insert(drafts: PortDraft[]) {
    const next = drafts.map((draft) => ({ ...draft, id: crypto.randomUUID() }));
    search('');
    select(next.length === 1 ? next[0].id : '');
    setOffset(Math.floor(ports.length / pageSize) * pageSize);
    focus.current = next.length === 1 ? 'name' : 'list';
    setAdding(false);
    update([...ports, ...next]);
  }
  function remove(id: string) {
    focus.current = 'list';
    select('');
    if (ports.length <= 5) search('');
    update(ports.filter((p) => p.id !== id));
  }
  function move(next: number) {
    select('');
    setOffset(next);
  }
  const modify = (port: NetworkPort) =>
    update(ports.map((p) => (p.id === port.id ? port : p)));
  return (
    <section className="network-ports" aria-label={t('network.ports')}>
      <div className="network-port-actions">
        <h3 ref={heading} tabIndex={-1}>
          {t('network.ports')} · {ports.length}
        </h3>
        <button
          className="button"
          type="button"
          disabled={full}
          onClick={() => insert([{ name: '' }])}
        >
          {t('network.addPort')}
        </button>
        <button
          className="button"
          type="button"
          disabled={full}
          onClick={() => setAdding(true)}
        >
          {t('network.series')}
        </button>
      </div>
      {adding && (
        <PortSeriesDialog
          t={t}
          device={device}
          ports={ports}
          close={() => setAdding(false)}
          insert={insert}
        />
      )}
      {compact && (
        <>
          <label className="network-port-search">
            {t('network.portSearch')}
            <input
              type="search"
              value={query}
              maxLength={120}
              onChange={(e) => {
                search(e.currentTarget.value);
                move(0);
              }}
            />
          </label>
          <div className="network-pages network-port-pages">
            <button
              type="button"
              className="button"
              hidden={matches.length <= pageSize}
              disabled={!start}
              aria-label={t('network.previousPorts')}
              onClick={() => move(start - pageSize)}
            >
              ‹
            </button>
            <span role="status">
              {matches.length > pageSize
                ? `${start + 1}–${start + rows.length} / ${matches.length}`
                : t('network.ports') + ' · ' + matches.length}
            </span>
            <button
              type="button"
              className="button"
              hidden={matches.length <= pageSize}
              disabled={start + pageSize >= matches.length}
              aria-label={t('network.nextPorts')}
              onClick={() => move(start + pageSize)}
            >
              ›
            </button>
          </div>
          <div className="network-port-list">
            {rows.map(({ id, name, patch }) => (
              <button
                type="button"
                key={id}
                className="network-socket"
                aria-pressed={selected === id}
                data-wired={used.has(id)}
                onClick={() => {
                  if (selected !== id) focus.current = 'name';
                  select(selected === id ? '' : id);
                }}
              >
                <strong>
                  <bdi>{name || t('network.port')}</bdi>
                </strong>
                {patch && <bdi>{patch}</bdi>}
                <span>
                  {invalid?.has(id) ? (
                    t('network.invalidPort')
                  ) : used.has(id) ? (
                    <bdi>
                      {[...new Set(used.get(id))]
                        .map(shortCableName)
                        .join(', ')}
                    </bdi>
                  ) : (
                    t('network.freePort')
                  )}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {shown.map((port) => (
        <div className="network-port" key={port.id}>
          <div className="network-grid">
            <label>
              {t('network.port')}
              <input
                ref={port.id === selected ? field : undefined}
                maxLength={80}
                required
                value={port.name}
                onChange={(e) =>
                  modify({ ...port, name: e.currentTarget.value })
                }
              />
            </label>
            <LinkFields
              t={t}
              value={port}
              update={(v) => modify(v as NetworkPort)}
            />
            <label>
              {t('network.patch')}
              <input
                maxLength={80}
                value={port.patch ?? ''}
                onChange={(e) =>
                  modify(change(port, 'patch', e.currentTarget.value))
                }
              />
            </label>
          </div>
          <div className="network-port-footer">
            <span>
              {[...new Set(used.get(port.id))].map(shortCableName).join(', ')}
            </span>
            <button
              type="button"
              className="button"
              disabled={used.has(port.id)}
              onClick={() => remove(port.id)}
            >
              {t('packs.remove')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
