import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  canonical,
  NETWORK_KEY,
  networkDevice,
  networkCable,
  validNetworkPage,
  type DeviceNetwork,
  type CableNetwork,
  type NetworkPort,
  type Node,
  type Connection,
  type Page,
} from '@koxora/project';
import {
  duplicatesNetworkPath,
  networkWarnings,
  type EditCommand,
} from '@koxora/editor-core';
import {
  deviceWiring,
  networkTargets,
  shortCableName,
  type SocketKey,
} from './network-targets';
import { change, invalidPortIds } from './network-drafts';
import { LinkFields, type Translate } from './network-fields';
import { NetworkPorts } from './network-ports';
import { CableList } from './network-cable-list';
import { PortOverview } from './network-port-list';
import { RackDialog } from './network-rack-dialog';
import './network-properties-dialog.css';

type Profile = DeviceNetwork | CableNetwork;
function DeviceFields({
  t,
  device,
  name,
  nodes,
  id,
  targets,
  invalid,
  update,
  used,
  initialPort,
}: {
  t: Translate;
  initialPort?: string;
  device: DeviceNetwork;
  name: string;
  nodes: Node[];
  id: string;
  targets: ReturnType<typeof networkTargets>;
  invalid?: Set<string>;
  update: (value: DeviceNetwork) => void;
  used: Map<string, string[]>;
}) {
  const [rackOpen, setRackOpen] = useState(false);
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
      <div className="network-rack-actions">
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
        <button
          type="button"
          className="button"
          onClick={() => setRackOpen(true)}
        >
          {t('network.rackView')}
        </button>
      </div>
      {rackOpen && (
        <RackDialog
          t={t}
          nodes={nodes}
          id={id}
          device={device}
          targets={targets}
          close={() => setRackOpen(false)}
          stage={(value) => {
            update(value);
            setRackOpen(false);
          }}
        />
      )}
      <NetworkPorts
        t={t}
        initialPort={initialPort}
        device={name}
        invalid={invalid}
        ports={device.ports}
        used={used}
        update={(ports) => update({ ...device, ports })}
      />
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
  const t: Translate = (key, values) => translate(locale, key, values);
  const targets = useMemo(
    () => networkTargets(base, (key) => translate(locale, key)),
    [base, locale],
  );
  const { names, items, groups } = targets;
  const [selection, select] = useState<{
    id?: string;
    port?: string;
    visit: number;
  }>({ id, visit: 0 });
  const picker = useRef<HTMLSelectElement>(null);
  function openItem(id: string, port?: string) {
    select(({ visit }) => ({ id, port, visit: visit + 1 }));
  }
  // Wait for the child dialog to restore focus before moving to the target.
  useEffect(() => {
    if (!selection.visit || selection.port) return;
    picker.current?.focus();
    picker.current?.scrollIntoView({ block: 'nearest' });
  }, [selection]);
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
  const invalid = new Map<string, Set<string>>();
  for (const original of base.nodes) {
    const draft = changes.get(original.id);
    if (!draft || !('ports' in draft)) continue;
    const ids = invalidPortIds(draft.ports, networkDevice(original)?.ports);
    if (ids.size) invalid.set(original.id, ids);
  }
  const valid = !invalid.size && validNetworkPage(page);
  const duplicate = valid && duplicatesNetworkPath(base, page.connections);
  const warnings = valid ? networkWarnings(page) : [];
  const item = items.get(selection.id ?? '') ?? groups[0]?.items[0];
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
          <div className="network-picker">
            <label>
              {t('network.item')}
              <select
                ref={picker}
                value={item.id}
                onChange={(e) => openItem(e.currentTarget.value)}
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
            <CableList
              t={t}
              page={page}
              targets={targets}
              warnings={warnings}
              valid={valid}
              openItem={openItem}
            />
            <PortOverview
              t={t}
              page={page}
              targets={targets}
              invalid={invalid}
              openItem={openItem}
            />
          </div>
          <p className={unconfigured ? 'network-shape-hint' : undefined}>
            {t(unconfigured ? 'network.shapeHint' : 'network.hint')}
          </p>
          {node && wiring && (
            <>
              <DeviceFields
                key={selection.visit}
                initialPort={selection.port}
                name={names.get(node.id)!}
                id={node.id}
                nodes={page.nodes}
                targets={targets}
                invalid={invalid.get(node.id)}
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
                    const cable = targets.cableNames.get(id);
                    const name = cable ? shortCableName(cable) : names.get(id);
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
                      <bdi key={id}>
                        {w.problem === 'rack'
                          ? t('network.rackReserved')
                          : name}
                      </bdi>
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
