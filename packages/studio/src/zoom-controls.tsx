import { Icon } from '@koxora/ui';
import type { Ref } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';

export type ZoomAction = 'in' | 'out' | 'reset' | 'fit';

export type ZoomHandler = (action: ZoomAction) => void;

export function ZoomControls({
  locale,
  output,
  level,
  minimum,
  maximum,
  onZoom,
}: {
  locale: string;
  output?: Ref<HTMLOutputElement>;
  level?: string;
  minimum?: boolean;
  maximum?: boolean;
  onZoom: ZoomHandler;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  return (
    <>
      <button
        type="button"
        className="button compact"
        aria-label={t('canvas.zoomOut')}
        disabled={minimum}
        onClick={() => onZoom('out')}
      >
        {t('canvas.minus')}
      </button>
      <output aria-live="off" ref={output} aria-label={t('canvas.zoom')}>
        {level}
      </output>
      <button
        type="button"
        className="button compact"
        aria-label={t('canvas.zoomIn')}
        disabled={maximum}
        onClick={() => onZoom('in')}
      >
        {t('canvas.plus')}
      </button>
      <button
        type="button"
        className="button compact zoom-action"
        aria-label={t('canvas.reset')}
        title={t('canvas.reset')}
        onClick={() => onZoom('reset')}
      >
        <Icon name="resetZoom" />
        <span>{t('canvas.reset')}</span>
      </button>
      <button
        type="button"
        className="button compact zoom-action"
        aria-label={t('canvas.fit')}
        title={t('canvas.fit')}
        onClick={() => onZoom('fit')}
      >
        <Icon name="fitContent" />
        <span>{t('canvas.fit')}</span>
      </button>
    </>
  );
}
