import { useMemo, useState } from 'react';
import { Dialog } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Page, Project } from '@koxora/project';
import {
  hasNetworkFrames,
  previewNetwork,
  type NetworkArrangement,
} from '@koxora/editor-core';
import { DiagramLivePreview } from './diagram-live-preview';
import './network-layout-dialog.css';

export function NetworkLayoutDialog({
  locale,
  project,
  base,
  ids,
  close,
  apply,
}: {
  locale: string;
  project: Project;
  base: Page;
  ids: string[];
  close: () => void;
  apply: (cmd: NetworkArrangement) => boolean;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [orthogonal, setOrthogonal] = useState(false);
  const [routeOnly, setRouteOnly] = useState(false);
  const [failed, setFailed] = useState(false);
  const plan = useMemo(
    () => previewNetwork(project, base, { ids, orthogonal, routeOnly }),
    [project, base, ids, orthogonal, routeOnly],
  );
  const format = new Intl.NumberFormat(locale);
  return (
    <Dialog
      title={t('network.arrange')}
      className="network-dialog"
      onCancel={close}
    >
      {!hasNetworkFrames(base) && (
        <label className="network-option">
          <input
            type="checkbox"
            checked={routeOnly}
            onChange={(event) => setRouteOnly(event.currentTarget.checked)}
          />
          {t('network.routeOnly')}
        </label>
      )}
      <p>{t(routeOnly ? 'network.routeHelp' : 'network.layoutHelp')}</p>
      {plan ? (
        <>
          {plan.summary ? (
            <div className="network-result" role="status">
              <strong>
                {t('network.rerouted')} · {format.format(plan.summary.rerouted)}
              </strong>
              {plan.summary.fixed > 0 && (
                <span>
                  {t('network.fixedRoutes')} ·{' '}
                  {format.format(plan.summary.fixed)}
                </span>
              )}
              {plan.summary.unresolved > 0 && (
                <span>
                  {t('network.noRoute')} ·{' '}
                  {format.format(plan.summary.unresolved)}
                </span>
              )}
            </div>
          ) : (
            <label className="network-option">
              <input
                type="checkbox"
                checked={orthogonal}
                onChange={(event) => setOrthogonal(event.currentTarget.checked)}
              />
              {t('network.orthogonal')}
            </label>
          )}
          <dl className="network-score" aria-live="polite">
            {(['overlaps', 'crossings', 'obstructions', 'length'] as const).map(
              (key) => (
                <div key={key}>
                  <dt>
                    {t(
                      key === 'length'
                        ? 'network.distance'
                        : key === 'obstructions'
                          ? 'network.blocked'
                          : `network.${key}`,
                    )}
                  </dt>
                  <dd>
                    {format.format(plan.before[key])} →{' '}
                    <b>{format.format(plan.after[key])}</b>
                    {key === 'length' ? ' px' : ''}
                  </dd>
                </div>
              ),
            )}
          </dl>
          <div className="network-viewport">
            <DiagramLivePreview
              locale={locale}
              zoomRef={null}
              scene={plan.scene}
              stale={false}
            />
          </div>
          {!plan.changed && !routeOnly && (
            <p role="status">{t('arrange.automatic.unchanged')}</p>
          )}
        </>
      ) : (
        <p role="status">
          {t(
            hasNetworkFrames(base)
              ? 'network.frames'
              : 'network.layoutUnavailable',
          )}
        </p>
      )}
      {failed && <p role="alert">{t('source.codeConflict')}</p>}
      <div className="dialog-actions">
        <button className="button" type="button" onClick={close}>
          {t('project.cancel')}
        </button>
        <button
          className="button primary"
          type="button"
          disabled={!plan?.changed || failed}
          onClick={() => {
            if (
              apply({ type: 'networkLayout', base, ids, orthogonal, routeOnly })
            )
              close();
            else setFailed(true);
          }}
        >
          {t('diagram.apply')}
        </button>
      </div>
    </Dialog>
  );
}
