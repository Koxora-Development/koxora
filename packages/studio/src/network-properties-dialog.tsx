import { useMemo, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { locales, translate, type MessageKey } from '@koxora/i18n';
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
  buildScene,
  duplicatesNetworkPath,
  isNetworkDevice,
  networkWarnings,
  readConnection,
  type EditCommand,
} from '@koxora/editor-core';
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
            <span>{used.get(port.id)?.join(' · ')}</span>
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
function options(base: Page, t: Translate) {
  const scene = buildScene(base);
  const editable = new Set(
    [...scene.nodes, ...scene.connections]
      .filter((n) => n.editable)
      .map((n) => n.id),
  );
  const names = new Map<string, string>();
  for (const [i, n] of base.nodes.entries()) {
    const name =
      (typeof n.content.text === 'string' && n.content.text.trim()) ||
      (Object.hasOwn(locales.en.messages, 'shape.' + n.kind)
        ? t(('shape.' + n.kind) as MessageKey)
        : n.kind);
    names.set(n.id, i + 1 + ' · ' + name.slice(0, 120));
  }
  const devices = base.nodes.filter(
    (n) => isNetworkDevice(n.kind) || networkDevice(n),
  );
  const deviceIds = new Set(devices.map((n) => n.id));
  const cables = base.connections.filter(
    (e) =>
      deviceIds.has(e.sourceId ?? '') ||
      deviceIds.has(e.targetId ?? '') ||
      networkCable(e),
  );
  for (const [i, e] of cables.entries()) {
    const text = readConnection(e).label.slice(0, 100);
    names.set(
      e.id,
      '#' +
        (i + 1) +
        ' · ' +
        (names.get(e.sourceId ?? '') ?? '—') +
        ' → ' +
        (names.get(e.targetId ?? '') ?? '—') +
        (text ? ' · ' + text : ''),
    );
  }
  return {
    names,
    items: [...devices, ...cables].filter((n) => editable.has(n.id)),
  };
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
  const { names, items } = useMemo(
    () => options(base, (key) => translate(locale, key)),
    [base, locale],
  );
  const [selected, select] = useState(id);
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
  const item = items.find((n) => n.id === selected) ?? items[0];
  const node = page.nodes.find((n) => n.id === item?.id),
    edge = page.connections.find((e) => e.id === item?.id);
  const cable: CableNetwork = (edge && networkCable(edge)) || { version: 1 };
  const used = new Map<string, string[]>();
  if (node)
    for (const e of page.connections) {
      for (const side of ['source', 'target'] as const) {
        const port =
          side === 'source'
            ? networkCable(e)?.sourcePort
            : networkCable(e)?.targetPort;
        if (port && node.id === (side === 'source' ? e.sourceId : e.targetId))
          used.set(port, [...(used.get(port) ?? []), names.get(e.id)!]);
      }
    }
  function update(value: Profile) {
    const next = new Map(changes);
    const original = item.extensions[NETWORK_KEY];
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
    if (canonical(original ?? empty) === canonical(value)) next.delete(item.id);
    else next.set(item.id, value);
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
              value={item.id}
              onChange={(e) => select(e.currentTarget.value)}
            >
              {items.map((i) => (
                <option value={i.id} key={i.id}>
                  {names.get(i.id)}
                </option>
              ))}
            </select>
          </label>
          <p>{t('network.hint')}</p>
          {node && (
            <DeviceFields
              key={node.id}
              device={networkDevice(node) ?? { version: 1, ports: [] }}
              update={update}
              used={used}
              t={t}
            />
          )}
          {edge && (
            <div key={edge.id} className="network-grid">
              {(['source', 'target'] as const).map((side) => {
                const key = side === 'source' ? 'sourcePort' : 'targetPort';
                const peer = page.nodes.find(
                  (n) =>
                    n.id ===
                    (side === 'source' ? edge.sourceId : edge.targetId),
                );
                const ports = peer && networkDevice(peer)?.ports;
                return (
                  <label key={side}>
                    {t(side === 'source' ? 'network.source' : 'network.target')}
                    <select
                      disabled={!ports?.length}
                      value={cable[key] ?? ''}
                      onChange={(e) =>
                        update(change(cable, key, e.currentTarget.value))
                      }
                    >
                      <option value="">—</option>
                      {ports?.map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
              <LinkFields
                t={t}
                value={cable}
                update={(value) => update(value as CableNetwork)}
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
                </strong>{' '}
                ·{' '}
                {[w.port, ...w.items.map((i) => names.get(i))]
                  .filter(Boolean)
                  .join(' · ')}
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
