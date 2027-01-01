import { useMemo, useState } from 'react';
import { Dialog } from '@koxora/ui';
import type { Page } from '@koxora/project';
import type { NetworkWarning } from '@koxora/editor-core';
import type { Translate } from './network-fields';
import { shortCableName, type networkTargets } from './network-targets';
import { cableRows, filterCables, type CableFilter } from './network-cables';
import { NetworkResults } from './network-results';
import './network-cable-list.css';

type CableRow = ReturnType<typeof cableRows>[number];
type Jump = (id: string, port?: string) => void;

function CableItem({
  row,
  t,
  jump,
}: {
  row: CableRow;
  t: Translate;
  jump: Jump;
}) {
  const { cable } = row;
  return (
    <li>
      <button
        type="button"
        className="network-socket"
        onClick={() => jump(row.id)}
        title={row.name}
      >
        <strong>
          <bdi>{shortCableName(row.name)}</bdi>
        </strong>
        {cable?.medium && <span>{t(`network.${cable.medium}`)}</span>}
        {cable?.speed !== undefined && (
          <span>
            {t('network.speed')} · <bdi>{cable.speed}</bdi>
          </span>
        )}
      </button>
      {(['source', 'target'] as const).map((side) => {
        const end = row[side];
        return (
          <button
            type="button"
            className="network-socket"
            key={side}
            disabled={!end}
            onClick={() => end && jump(end.id, end.port?.id)}
          >
            <span>{t(`network.${side}`)}</span>
            <strong>
              <bdi>{end?.name ?? '—'}</bdi>
            </strong>
            <span className="cable-port">
              {end?.port ? (
                <bdi>{end.port.name || t('network.invalidPort')}</bdi>
              ) : (
                <span>{t('network.unassigned')}</span>
              )}
              {end?.port?.patch && (
                <>
                  {' '}
                  · <bdi>{end.port.patch}</bdi>
                </>
              )}
            </span>
          </button>
        );
      })}
      {!!row.problems.length && (
        <strong className="cable-problems">
          {row.problems
            .map((problem) => t(`network.warning.${problem}`))
            .join(' · ')}
        </strong>
      )}
    </li>
  );
}

export function CableList({
  t,
  page,
  targets,
  warnings,
  valid,
  openItem,
}: {
  t: Translate;
  page: Page;
  targets: ReturnType<typeof networkTargets>;
  warnings: NetworkWarning[];
  valid: boolean;
  openItem: Jump;
}) {
  const [open, setOpen] = useState(false);
  const [query, search] = useState('');
  const [filter, show] = useState<CableFilter>('allCables');
  const [offset, move] = useState(0);
  const rows = useMemo(
    () => (open ? cableRows(page, targets, warnings) : []),
    [open, page, targets, warnings],
  );
  const active = !valid && filter === 'cableWarnings' ? 'allCables' : filter;
  const matches = filterCables(rows, query, active);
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
        {t('network.cableList')}
      </button>
      {open && (
        <Dialog
          title={t('network.cableList')}
          className="network-dialog network-properties network-cable-list"
          onCancel={() => setOpen(false)}
        >
          <div className="cable-tools">
            <label>
              {t('network.cableSearch')}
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
              {t('network.cableFilter')}
              <select
                value={active}
                onChange={(e) => {
                  show(e.currentTarget.value as CableFilter);
                  move(0);
                }}
              >
                {(['allCables', 'missingPorts', 'cableWarnings'] as const).map(
                  (key) => (
                    <option
                      value={key}
                      disabled={!valid && key === 'cableWarnings'}
                      key={key}
                    >
                      {t(`network.${key}`)}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>
          <p>{t('network.cableListHelp')}</p>
          {!valid && <p role="alert">{t('network.cableChecksPaused')}</p>}
          <NetworkResults
            t={t}
            kind="cables"
            matches={matches}
            offset={offset}
            move={move}
            renderRow={(row) => (
              <CableItem key={row.id} row={row} t={t} jump={jump} />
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
