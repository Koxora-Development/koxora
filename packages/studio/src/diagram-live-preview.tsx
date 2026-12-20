import { useLayoutEffect, useRef, useState } from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import type { Scene } from '@koxora/editor-core';
import { renderStaticScene } from './svg-renderer';

export function DiagramLivePreview({
  locale,
  scene,
  stale,
}: {
  locale: string;
  scene: Scene | null;
  stale: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const t = (key: MessageKey) => translate(locale, key);
  useLayoutEffect(() => {
    const root = svg.current;
    if (!root || !scene?.bounds) return;
    const { x, y, width, height } = scene.bounds;
    root.setAttribute(
      'viewBox',
      [x - 36, y - 36, width + 72, height + 72].join(' '),
    );
    root.replaceChildren(renderStaticScene(scene, locale));
  }, [scene, locale]);
  return (
    <section className="source-preview" aria-label={t('source.live')}>
      <div className="source-preview-tools">
        <span className={stale ? 'source-stale' : ''}>
          {stale ? t('source.stale') : t('source.live')}
        </span>
        {scene && (
          <div>
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('canvas.zoomOut')}
              title={t('canvas.zoomOut')}
              disabled={zoom <= 1}
              onClick={() => setZoom(Math.max(1, zoom / 1.5))}
            >
              −
            </button>
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('canvas.fit')}
              title={t('canvas.fit')}
              onClick={() => setZoom(1)}
            >
              <Icon name="expand" />
            </button>
            <button
              type="button"
              className="office-tool-button"
              aria-label={t('canvas.zoomIn')}
              title={t('canvas.zoomIn')}
              disabled={zoom >= 16}
              onClick={() => setZoom(Math.min(16, zoom * 1.5))}
            >
              <Icon name="plus" />
            </button>
          </div>
        )}
      </div>
      <div className="source-viewport" tabIndex={scene ? 0 : undefined}>
        {scene ? (
          <svg
            ref={svg}
            aria-label={t('export.graph.preview')}
            role="img"
            className="diagram-text-preview"
            style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}
          />
        ) : (
          <div className="source-welcome">
            <Icon name="edit" />
            <p>{t('import.graph.description')}</p>
          </div>
        )}
      </div>
    </section>
  );
}
