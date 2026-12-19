import { useEffect, useEffectEvent, useId, useState } from 'react';
import { Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import {
  activateWebUpdate,
  observeWebUpdates,
  type Activation,
} from './web-updates';
import './web-update-notice.css';

type Update = {
  worker: ServiceWorker;
  phase: 'available' | 'later' | 'blocked' | 'reloading' | 'error';
};

export function WebUpdateNotice({
  workers,
  locale,
  blocked,
  canReload,
}: {
  workers: ServiceWorkerContainer;
  locale: string;
  blocked: boolean;
  canReload: () => boolean;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const description = useId();
  const [update, setUpdate] = useState<Update | null>(null);
  useEffect(
    () =>
      observeWebUpdates(workers, (worker) => {
        setUpdate(worker && { worker, phase: 'available' });
      }),
    [workers],
  );

  const complete = useEffectEvent(
    (worker: ServiceWorker, result: Activation) => {
      if (update?.worker !== worker || update.phase !== 'reloading') return;
      if (result === 'ready' && !document.hidden && !blocked && canReload()) {
        window.location.reload();
        return;
      }
      setUpdate({ worker, phase: result === 'error' ? 'error' : 'blocked' });
    },
  );
  useEffect(() => {
    if (update?.phase !== 'reloading') return;
    return activateWebUpdate(workers, update.worker, (result) =>
      complete(update.worker, result),
    );
  }, [workers, update]);

  const later = update?.phase === 'later';
  const reloading = update?.phase === 'reloading';
  const message = reloading
    ? 'updates.webReloading'
    : blocked || update?.phase === 'blocked'
      ? 'updates.webBlocked'
      : update?.phase === 'error'
        ? 'updates.webError'
        : 'updates.webReady';
  return (
    <>
      <span className="sr-only" aria-live="polite">
        {update &&
          !later &&
          t(update.phase === 'available' ? 'updates.notice' : message)}
      </span>
      {update && (
        <div
          className={later ? 'web-update-collapsed' : 'web-update-notice'}
          role="group"
          aria-label={t('updates.notice')}
          onPointerDown={(event) => {
            // Moving focus out of the canvas can cancel an unfinished stroke.
            if (
              event.target instanceof Element &&
              event.target.closest('button')
            )
              event.preventDefault();
          }}
        >
          {!later && (
            <div className="web-update-message">
              <Icon name="refresh" />
              <strong>{t('updates.notice')}</strong>
              <p id={description}>{t(message)}</p>
            </div>
          )}
          <button
            type="button"
            className={
              later ? 'office-tool-button office-update-button' : 'button'
            }
            onClick={() =>
              setUpdate({ ...update, phase: later ? 'available' : 'later' })
            }
          >
            {later && <Icon name="refresh" />}
            {t(later ? 'updates.notice' : 'updates.webLater')}
          </button>
          {!later && (
            <button
              type="button"
              className="button primary"
              aria-describedby={description}
              disabled={blocked || reloading}
              onClick={() =>
                setUpdate({
                  ...update,
                  phase:
                    !document.hidden && canReload() ? 'reloading' : 'blocked',
                })
              }
            >
              {t('updates.webReload')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
