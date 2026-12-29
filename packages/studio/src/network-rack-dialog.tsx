import { useMemo, useRef, useState } from 'react';
import {
  MAX_RACK_UNITS,
  rackKey,
  type DeviceNetwork,
  type Node,
} from '@koxora/project';
import { Dialog } from '@koxora/ui';
import { change } from './network-drafts';
import type { Translate } from './network-fields';
import { rackNames, rackPlan } from './network-rack';
import type { networkTargets } from './network-targets';
import './network-rack-dialog.css';

export function RackDialog({
  t,
  nodes,
  id,
  device,
  targets,
  stage,
  close,
}: {
  t: Translate;
  nodes: Node[];
  id: string;
  device: DeviceNetwork;
  targets: ReturnType<typeof networkTargets>;
  stage: (value: DeviceNetwork) => void;
  close: () => void;
}) {
  const [draft, setDraft] = useState(device);
  const [top, setTop] = useState(String(MAX_RACK_UNITS));
  const unit = useRef<HTMLInputElement>(null);
  const racks = useMemo(
    () => rackNames(nodes, targets.items),
    [nodes, targets],
  );
  const key = rackKey(draft.rack ?? '');
  const existing = racks.find((r) => rackKey(r) === key);
  const limit = /^\d{1,3}$/.test(top) ? Number(top) : 0;
  const plan = rackPlan(nodes, id, draft, limit);
  const name = targets.names.get(id)!;
  function choose(start: number) {
    setDraft({ ...draft, unit: start });
    unit.current?.focus();
    unit.current?.select();
  }
  const problem =
    plan.first === undefined
      ? 'network.rackFull'
      : plan.overlap
        ? 'network.warning.rack'
        : !plan.placed
          ? 'network.rackChoose'
          : undefined;
  return (
    <Dialog
      title={t('network.rackView')}
      className="network-dialog network-properties network-rack"
      onCancel={close}
    >
      <div className="rack-columns">
        <div>
          <strong>
            <bdi>{name}</bdi>
          </strong>
          <p>{t('network.rackHelp')}</p>
          <div className="network-grid">
            {racks.length > 0 && (
              <label>
                {t('network.rackList')}
                <select
                  value={existing ?? ''}
                  onChange={(e) =>
                    setDraft(change(draft, 'rack', e.currentTarget.value))
                  }
                >
                  <option value="">—</option>
                  {racks.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {t('network.rack')}
              <input
                value={draft.rack ?? ''}
                maxLength={80}
                onChange={(e) =>
                  setDraft(change(draft, 'rack', e.currentTarget.value))
                }
              />
            </label>
            <label>
              {t('network.rackLimit')}
              <input
                inputMode="numeric"
                maxLength={16}
                value={top}
                onChange={(e) => setTop(e.currentTarget.value)}
              />
            </label>
            <label>
              {t('network.height')}
              <input
                inputMode="numeric"
                maxLength={16}
                placeholder="1"
                value={draft.height ?? ''}
                onChange={(e) =>
                  setDraft(change(draft, 'height', e.currentTarget.value, true))
                }
              />
            </label>
            <label>
              {t('network.unit')}
              <input
                inputMode="numeric"
                ref={unit}
                maxLength={16}
                value={draft.unit ?? ''}
                onChange={(e) =>
                  setDraft(change(draft, 'unit', e.currentTarget.value, true))
                }
              />
            </label>
          </div>
          <button
            type="button"
            className="button rack-first"
            disabled={plan.first === undefined || plan.first === draft.unit}
            onClick={() => plan.first !== undefined && choose(plan.first)}
          >
            {t('network.rackFirst')}
            {plan.first !== undefined && <span> · {plan.first}</span>}
          </button>
          {plan.bands && (
            <div role="status" aria-atomic="true">
              {problem && <p className="rack-note">{t(problem)}</p>}
              {plan.outside && <p>{t('network.rackOutside')}</p>}
              <div className="rack-stats">
                <strong>{t('network.rackFree', { count: plan.free })}</strong>
                <strong data-conflict={plan.conflicts > 0}>
                  {t('network.rackConflicts', { count: plan.conflicts })}
                </strong>
              </div>
            </div>
          )}
        </div>
        {plan.error ? (
          <div className="rack-placeholder" role="status">
            {t(plan.error)}
          </div>
        ) : (
          <ol className="rack-elevation" aria-label={t('network.rackView')}>
            {plan.bands.map(({ low, high, occupants, count, selected }) => {
              const size = high - low + 1;
              const conflict = count + Number(selected) > 1;
              const range = t('network.rackRange', {
                range: low === high ? low : low + '–' + high,
              });
              const fits = size >= (draft.height ?? 1);
              return (
                <li key={low} data-selected={selected} data-conflict={conflict}>
                  <span className="rack-range">{range}</span>
                  {count || selected ? (
                    <div className="rack-device">
                      {conflict && <strong>{t('network.warning.rack')}</strong>}
                      {selected && (
                        <strong>
                          <bdi>{name}</bdi>
                        </strong>
                      )}
                      {occupants.map((owner) => (
                        <bdi key={owner}>
                          {targets.items.has(owner)
                            ? targets.names.get(owner)
                            : t('network.rackReserved')}
                        </bdi>
                      ))}
                      {count > occupants.length && (
                        <span>+ {count - occupants.length}</span>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="rack-gap"
                      disabled={!fits}
                      aria-label={
                        range + ' · ' + t('network.rackFree', { count: size })
                      }
                      onClick={() => choose(low)}
                    >
                      {t('network.rackFree', { count: size })}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={close}>
          {t('project.cancel')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!plan.placed || plan.overlap}
          onClick={() => stage(draft)}
        >
          {t('network.rackStage')}
        </button>
      </div>
    </Dialog>
  );
}
