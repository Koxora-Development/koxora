import { useMemo, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  canonical,
  MAX_NETWORK_PORTS,
  NETWORK_KEY,
  networkDevice,
  networkCable,
  networkMedia,
  validNetworkPage,
  type DeviceNetwork,
  type CableNetwork,
  type NetworkPort,
  type Node,
  type Connection,
  type Page,
  type LinkDetails,
} from '@koxora/project';
import {
  duplicatesNetworkPath,
  networkWarnings,
  type EditCommand,
} from '@koxora/editor-core';
import {
  deviceWiring,
  networkTargets,
  type SocketKey,
} from './network-targets';
import './network-properties-dialog.css';

type Profile = DeviceNetwork | CableNetwork;
type Translate = (key: MessageKey) => string;
function change<T extends object>(
  value: T,
  key: keyof T,
  raw: string,
  number = false,
): T {
  const next = { ...value };
  if (raw === '') delete next[key];
  // Keep incomplete numeric input across item changes. Validation refuses
  // non-integer drafts and only the empty string explicitly clears a value.
  else
    Object.assign(next, {
      [key]: number && /^\d{1,9}$/.test(raw) ? Number(raw) : raw,
    });
  return next;
}
function LinkFields({
  t,
  value,
  update,
}: {
  t: Translate;
  value: LinkDetails;
  update: (v: LinkDetails) => void;
}) {
  return (
    <>
      <label>
        {t('network.medium')}
        <select
          value={value.medium ?? ''}
          onChange={(e) =>
            update(change(value, 'medium', e.currentTarget.value))
          }
        >
          <option value="">—</option>
          {networkMedia.map((m) => (
            <option key={m} value={m}>
              {t(('network.' + m) as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('network.speed')}
        <input
          type="text"
          inputMode="numeric"
          maxLength={16}
          value={value.speed ?? ''}
          onChange={(e) =>
            update(change(value, 'speed', e.currentTarget.value, true))
          }
        />
      </label>
    </>
  );
}

function DeviceFields({
  t,
  device,
  update,
  used,
}: {
  t: Translate;
  device: DeviceNetwork;
  update: (value: DeviceNetwork) => void;
  used: Map<string, string[]>;
}) {
  const modify = (index: number, port: NetworkPort) =>
    update({
      ...device,
      ports: device.ports.map((p, i) => (index === i ? port : p)),
    });
  return (
    <>
      <div className="network-grid network-addresses">
        {(['ip', 'mac', 'vlan', 'rack', 'unit', 'height'] as const).map(
          (key) => {
            const numeric =
              key === 'vlan' || key === 'unit' || key === 'height';
            return (
              <label key={key}>
                {t(('network.' + key) as MessageKey)}
                <input
                  type="text"
                  inputMode={numeric ? 'numeric' : undefined}
                  maxLength={80}
                  value={device[key] ?? ''}
                  placeholder={
                    key === 'ip'
                      ? '192.0.2.1/24'
                      : key === 'mac'
                        ? '00:11:22:33:44:55'
                        : undefined
                  }
                  onChange={(e) =>
                    update(change(device, key, e.currentTarget.value, numeric))
                  }
                />
              </label>
            );
          },
        )}
      </div>
      <label className="network-option">
        <input
          type="checkbox"
          checked={!!device.pinned}
          onChange={(e) =>
            update({ ...device, pinned: e.currentTarget.checked })
          }
        />
        {t('network.pin')}
      </label>
      <h3>
        {t('network.ports')} · {device.ports.length}
      </h3>
      {device.ports.map((port, index) => (
        <div className="network-port" key={port.id}>
          <div className="network-grid">
            <label>
              {t('network.port')}
              <input
                maxLength={80}
                required
                value={port.name}
                onChange={(e) =>
                  modify(index, { ...port, name: e.currentTarget.value })
                }
              />
            </label>
            <LinkFields
              t={t}
              value={port}
              update={(v) => modify(index, v as NetworkPort)}
            />
            <label>
              {t('network.patch')}
              <input
                maxLength={80}
                value={port.patch ?? ''}
                onChange={(e) =>
                  modify(index, change(port, 'patch', e.currentTarget.value))
                }
              />
            </label>
          </div>
          <div className="network-port-footer">
            <span>{[...new Set(used.get(port.id))].join(', ')}</span>
            <button
              type="button"
              className="button"
              disabled={used.has(port.id)}
              onClick={() =>
                update({
                  ...device,
                  ports: device.ports.filter((p) => p !== port),
                })
              }
            >
              {t('packs.remove')}
            </button>
          </div>
        </div>
      ))}
      <button
        className="button"
        type="button"
        disabled={device.ports.length >= MAX_NETWORK_PORTS}
        onClick={() =>
          update({
            ...device,
            ports: [...device.ports, { id: crypto.randomUUID(), name: '' }],
          })
        }
      >
        {t('network.addPort')}
      </button>
    </>
  );
}
type Update = (id: string, value: Profile) => void;

function SocketPicker({
  t,
  edge,
  socket,
  ports,
  update,
  description,
}: {
  t: Translate;
  edge: Connection;
  socket: SocketKey;
  ports: NetworkPort[];
  update: Update;
  description?: string;
}) {
  const title = t(
    socket === 'sourcePort' ? 'network.source' : 'network.target',
  );
  const cable: CableNetwork = networkCable(edge) ?? { version: 1 };
  return (
    <label>
      {title}
      <select
        aria-label={description ? title + ' · ' + description : title}
        disabled={!ports.length}
        value={cable[socket] ?? ''}
        onChange={(e) =>
          update(edge.id, change(cable, socket, e.currentTarget.value))
        }
      >
        <option value="">—</option>
        {ports.map((p) => (
          <option value={p.id} key={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// Each picker can have up to 256 options. Bound the number mounted at once
// even on a distribution switch with hundreds of attached cables.
const pageSize = 6;
function Wiring({
  locale,
  rows,
  ports,
  names,
  open,
  update,
}: {
  locale: string;
  rows: ReturnType<typeof deviceWiring>['rows'];
  ports: NetworkPort[];
  names: Map<string, string>;
  open: (id: string) => void;
  update: Update;
}) {
  const [start, setStart] = useState(0);
  const t = (key: MessageKey) => translate(locale, key);
  if (!rows.length) return null;
  return (
    <section className="network-wiring" aria-label={t('network.connected')}>
      <h3>{t('network.connected')}</h3>
      {rows.length > pageSize && (
        <div className="network-pages">
          <button
            type="button"
            className="button"
            disabled={!start}
            aria-label={t('ribbon.previousConnections')}
            onClick={() => setStart(start - pageSize)}
          >
            ‹
          </button>
          <span role="status">
            {translate(locale, 'ribbon.connectionResults', {
              start: start + 1,
              end: Math.min(start + pageSize, rows.length),
              count: rows.length,
            })}
          </span>
          <button
            type="button"
            className="button"
            disabled={start + pageSize >= rows.length}
            aria-label={t('ribbon.nextConnections')}
            onClick={() => setStart(start + pageSize)}
          >
            ›
          </button>
        </div>
      )}
      {rows.slice(start, start + pageSize).map(({ edge, socket }) => {
        const name = names.get(edge.id)!;
        return (
          <div className="network-wire" key={edge.id + ':' + socket}>
            <button
              type="button"
              className="network-jump button"
              onClick={() => open(edge.id)}
            >
              <bdi>{name}</bdi>
            </button>
            <SocketPicker
              t={t}
              edge={edge}
              socket={socket}
              ports={ports}
              update={update}
              description={name}
            />
          </div>
        );
      })}
    </section>
  );
}
export function NetworkPropertiesDialog({
  locale,
  base,
  id,
  apply,
  close,
}: {
  locale: string;
  base: Page;
  id?: string;
  apply: (cmd: EditCommand) => boolean;
  close: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const targets = useMemo(
    () => networkTargets(base, (key) => translate(locale, key)),
    [base, locale],
  );
  const { names, items, groups } = targets;
  const [selected, select] = useState(id);
  const picker = useRef<HTMLSelectElement>(null);
  function openItem(next: string) {
    select(next);
    picker.current?.focus();
    picker.current?.scrollIntoView({ block: 'nearest' });
  }
  const [changes, setChanges] = useState(() => new Map<string, Profile>());
  const [failed, setFailed] = useState(false);
  const page = useMemo(() => {
    function preview<T extends Node | Connection>(item: T) {
      const value = changes.get(item.id);
      if (!value) return item;
      return {
        ...item,
        extensions: { ...item.extensions, [NETWORK_KEY]: value },
      };
    }
    return {
      ...base,
      nodes: base.nodes.map((n) => preview(n)),
      connections: base.connections.map((e) => preview(e)),
    };
  }, [base, changes]);
  const valid = validNetworkPage(page);
  const duplicate = valid && duplicatesNetworkPath(base, page.connections);
  const warnings = valid ? networkWarnings(page) : [];
  const item = items.get(selected ?? '') ?? groups[0]?.items[0];
  const node = page.nodes.find((n) => n.id === item?.id),
    edge = page.connections.find((e) => e.id === item?.id);
  const cable: CableNetwork = (edge && networkCable(edge)) || { version: 1 };
  const wiring = node && deviceWiring(node.id, page.connections, targets);
  const unconfigured =
    node && targets.shapes.has(node.id) && !networkDevice(node);
  function update(itemId: string, value: Profile) {
    // Always compare with the original item, including when a device's
    // socket picker changes a cable rather than the selected node.
    const original = items.get(itemId)!.extensions[NETWORK_KEY];
    const next = new Map(changes);
    const empty = 'ports' in value ? { version: 1, ports: [] } : { version: 1 };
    if (
      'ports' in value &&
      value.pinned === false &&
      (original as DeviceNetwork | undefined)?.pinned === undefined
    ) {
      const normalized = { ...value };
      delete normalized.pinned;
      value = normalized;
    }
    if (canonical(original ?? empty) === canonical(value)) next.delete(itemId);
    else next.set(itemId, value);
    setChanges(next);
  }
  return (
    <Dialog
      title={t('network.properties')}
      className="network-dialog network-properties"
      onCancel={close}
    >
      {item ? (
        <>
          <label>
            {t('network.item')}
            <select
              ref={picker}
              value={item.id}
              onChange={(e) => select(e.currentTarget.value)}
            >
              {groups.map((group) => (
                <optgroup key={group.label} label={t(group.label)}>
                  {group.items.map((i) => (
                    <option value={i.id} key={i.id}>
                      {names.get(i.id)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <p className={unconfigured ? 'network-shape-hint' : undefined}>
            {t(unconfigured ? 'network.shapeHint' : 'network.hint')}
          </p>
          {node && wiring && (
            <>
              <DeviceFields
                key={node.id}
                device={networkDevice(node) ?? { version: 1, ports: [] }}
                update={(value) => update(node.id, value)}
                used={wiring.used}
                t={t}
              />
              <Wiring
                key={'wiring-' + node.id}
                locale={locale}
                rows={wiring.rows}
                ports={networkDevice(node)?.ports ?? []}
                names={names}
                open={openItem}
                update={update}
              />
            </>
          )}
          {edge && (
            <div key={edge.id} className="network-grid">
              {(['sourcePort', 'targetPort'] as const).map((socket) => {
                const peer = page.nodes.find(
                  (n) =>
                    n.id ===
                    (socket === 'sourcePort' ? edge.sourceId : edge.targetId),
                );
                return (
                  <div key={socket} className="network-endpoint">
                    <SocketPicker
                      t={t}
                      edge={edge}
                      socket={socket}
                      ports={(peer && networkDevice(peer)?.ports) ?? []}
                      update={update}
                    />
                    {peer && items.has(peer.id) && (
                      <button
                        type="button"
                        className="network-jump button"
                        onClick={() => openItem(peer.id)}
                      >
                        <bdi>{names.get(peer.id)}</bdi>
                      </button>
                    )}
                  </div>
                );
              })}
              <LinkFields
                t={t}
                value={cable}
                update={(value) => update(edge.id, value as CableNetwork)}
              />
            </div>
          )}
        </>
      ) : (
        <p>{t('network.empty')}</p>
      )}
      <div aria-live="polite">
        {!valid && <p role="alert">{t('network.invalid')}</p>}
        {duplicate && <p role="alert">{t('diagram.error.duplicate')}</p>}
        {warnings.length > 0 && (
          <ul className="network-warnings">
            {warnings.slice(0, 50).map((w, i) => (
              <li key={i}>
                <strong>
                  {t(('network.warning.' + w.problem) as MessageKey)}
                </strong>
                {w.port && (
                  <>
                    {' '}
                    · <bdi>{w.port}</bdi>
                  </>
                )}
                <div className="network-affected">
                  {Array.from(new Set(w.items), (id) => {
                    const name = targets.cableNames.get(id) ?? names.get(id);
                    return items.has(id) ? (
                      <button
                        key={id}
                        type="button"
                        className="network-jump button"
                        onClick={() => openItem(id)}
                      >
                        <bdi>{name}</bdi>
                      </button>
                    ) : (
                      <bdi key={id}>{name}</bdi>
                    );
                  })}
                </div>
              </li>
            ))}
            {warnings.length > 50 && <li>+ {warnings.length - 50}</li>}
          </ul>
        )}
      </div>
      {failed && <p role="alert">{t('source.codeConflict')}</p>}
      <div className="dialog-actions">
        <button className="button" type="button" onClick={close}>
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!valid || duplicate || !changes.size || failed}
          onClick={() => {
            const entries = Array.from(changes, ([id, value]) => ({
              id,
              value,
            }));
            if (apply({ type: 'network', entries, base })) close();
            else setFailed(true);
          }}
        >
          {t('diagram.apply')}
        </button>
      </div>
    </Dialog>
  );
}
