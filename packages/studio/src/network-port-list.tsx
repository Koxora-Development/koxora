import { useId, useMemo, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { networkMedia, type Page } from '@koxora/project';
import type { Translate } from './network-fields';
import { shortCableName, type networkTargets } from './network-targets';
import { NetworkResults } from './network-results';
import {
  filterPorts,
  orderedCables,
  portRows,
  portStates,
  type PortMedium,
  type PortRow,
  type PortState,
} from './network-port-overview';
import './network-port-list.css';

type Jump = (id: string, port?: string) => void;

function PortItem({
  row,
  query,
  invalid,
  t,
  jump,
}: {
  row: PortRow;
  query: string;
  invalid: boolean;
  t: Translate;
  jump: Jump;
}) {
  const { port, ends } = row;
  const cables = orderedCables(row.cables, query);
  const [more, expand] = useState(false);
  const state = ends > 1 ? 'sharedPorts' : ends ? 'occupiedPort' : 'freePort';
  function cableButton({ id, name }: PortRow['cables'][number]) {
    return (
      <button
        key={id}
        type="button"
        title={name}
        className="network-jump button"
        onClick={() => jump(id)}
      >
        <bdi>{shortCableName(name)}</bdi>
      </button>
    );
  }
  return (
    <li>
      <button
        type="button"
        className="network-socket"
        onClick={() => jump(row.deviceId, port.id)}
      >
        <span>
          <bdi>{row.name}</bdi>
          <strong>
            <bdi>{port.name || t('network.invalidPort')}</bdi>
          </strong>
          {port.patch && <bdi>{port.patch}</bdi>}
        </span>
        <span>
          <strong data-state={state}>
            {t(`network.${state}`)}
            {ends > 1 && ' · ' + ends}
          </strong>
          {port.medium && <span>{t(`network.${port.medium}`)}</span>}
          {port.speed !== undefined && (
            <span>
              {t('network.speed')} · <bdi>{port.speed}</bdi>
            </span>
          )}
          {invalid && port.name && <span>{t('network.invalidPort')}</span>}
        </span>
      </button>
      <div className="port-cables">
        {row.reserved && <span>{t('network.reservedPort')}</span>}
        {cables.slice(0, 2).map(cableButton)}
        {cables.length > 2 && (
          <details onToggle={(event) => expand(event.currentTarget.open)}>
            <summary>
              {t('network.moreCables', { count: cables.length - 2 })}
            </summary>
            {more && cables.slice(2).map(cableButton)}
          </details>
        )}
      </div>
    </li>
  );
}

export function PortOverview({
  t,
  page,
  targets,
  invalid,
  openItem,
}: {
  t: Translate;
  page: Page;
  targets: ReturnType<typeof networkTargets>;
  invalid: Map<string, Set<string>>;
  openItem: Jump;
}) {
  const [open, setOpen] = useState(false);
  const [query, search] = useState('');
  const [state, show] = useState<PortState>('allPorts');
  const [medium, select] = useState<PortMedium>('allMedia');
  const [offset, move] = useState(0);
  const prefix = useId();
  const rows = useMemo(
    () => (open ? portRows(page, targets) : []),
    [open, page, targets],
  );
  // Status counters describe the current search and medium. A port with
  // several assignments is occupied only once.
  const groups = useMemo(() => {
    const allPorts = filterPorts(rows, query, 'allPorts', medium);
    return {
      allPorts,
      freePorts: filterPorts(allPorts, '', 'freePorts', 'allMedia'),
      occupiedPorts: filterPorts(allPorts, '', 'occupiedPorts', 'allMedia'),
      sharedPorts: filterPorts(allPorts, '', 'sharedPorts', 'allMedia'),
    };
  }, [rows, query, medium]);
  function jump(id: string, port?: string) {
    setOpen(false);
    openItem(id, port);
  }
  return (
    <>
      <button
        type="button"
        className="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {t('network.portOverview')}
      </button>
      {open && (
        <Dialog
          title={t('network.portOverview')}
          className="network-dialog network-properties network-port-overview"
          onCancel={() => setOpen(false)}
        >
          <div className="port-overview-tools">
            <label>
              {t('network.portOverviewSearch')}
              <input
                type="search"
                maxLength={120}
                value={query}
                onChange={(e) => {
                  search(e.currentTarget.value);
                  move(0);
                }}
              />
            </label>
            <label>
              {t('network.medium')}
              <select
                value={medium}
                onChange={(e) => {
                  select(e.currentTarget.value as PortMedium);
                  move(0);
                }}
              >
                <option value="allMedia">{t('network.allMedia')}</option>
                {networkMedia.map((m) => (
                  <option key={m} value={m}>
                    {t(`network.${m}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            className="port-states"
            role="group"
            aria-label={t('network.portState')}
          >
            {portStates.map((key) => (
              <button
                type="button"
                key={key}
                className="network-socket"
                aria-pressed={key === state}
                aria-label={t(`network.${key}`)}
                aria-describedby={prefix + key}
                onClick={() => {
                  show(key);
                  move(0);
                }}
              >
                <span>{t(`network.${key}`)}</span>
                <strong id={prefix + key}>{groups[key].length}</strong>
              </button>
            ))}
          </div>
          <p>
            {t(rows.length ? 'network.portOverviewHelp' : 'network.shapeHint')}
          </p>
          <NetworkResults
            t={t}
            kind="ports"
            matches={groups[state]}
            offset={offset}
            move={move}
            renderRow={(row) => (
              <PortItem
                key={row.deviceId + ':' + row.port.id}
                row={row}
                query={query}
                t={t}
                invalid={!!invalid.get(row.deviceId)?.has(row.port.id)}
                jump={jump}
              />
            )}
          />
          <div className="dialog-actions">
            <button
              type="button"
              className="button"
              onClick={() => setOpen(false)}
            >
              {t('office.close')}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
