import {
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import { ZOOM_LIMITS, clampZoom, type Scene } from '@koxora/editor-core';
import { ZoomControls, type ZoomHandler } from './zoom-controls';
import { renderStaticScene } from './svg-renderer';

export function DiagramLivePreview({
  zoomRef,
  locale,
  scene,
  stale,
}: {
  zoomRef: Ref<ZoomHandler>;
  locale: string;
  scene: Scene | null;
  stale: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const embedded = !!zoomRef;
  const [zoom, setZoom] = useState(1);
  const [scale, setScale] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const level = scale ?? fit;
  const changeZoom: ZoomHandler = (action) => {
    if (!scene?.bounds) return;
    if (action === 'fit') setScale(null);
    else if (action === 'reset') setScale(1);
    else
      setScale((current) =>
        clampZoom((current ?? fit) * (action === 'in' ? 1.25 : 0.8)),
      );
  };
  useImperativeHandle(zoomRef, () => changeZoom);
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
    const viewport = root.parentElement;
    if (!embedded || !viewport) return;
    // Keep auto-fit responsive until the user chooses a fixed zoom level.
    const measure = () => {
      const ratio = Math.min(
        viewport.clientWidth / (width + 72),
        viewport.clientHeight / (height + 72),
      );
      if (ratio > 0) setFit(ratio);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [scene, locale, embedded]);
  return (
    <section className="source-preview" aria-label={t('source.live')}>
      <div className="source-preview-tools">
        <span className={stale ? 'source-stale' : ''}>
          {stale ? t('source.stale') : t('source.live')}
        </span>
        {!embedded && scene && (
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
            style={
              embedded && scale !== null && scene.bounds
                ? {
                    width: (scene.bounds.width + 72) * scale,
                    height: (scene.bounds.height + 72) * scale,
                  }
                : { width: zoom * 100 + '%', height: zoom * 100 + '%' }
            }
          />
        ) : (
          <div className="source-welcome">
            <Icon name="edit" />
            <p>{t('import.graph.description')}</p>
          </div>
        )}
      </div>
      {embedded && scene && (
        <div className="canvas-navigation canvas-options">
          <ZoomControls
            locale={locale}
            level={new Intl.NumberFormat(locale, { style: 'percent' }).format(
              level,
            )}
            minimum={level <= ZOOM_LIMITS.min}
            maximum={level >= ZOOM_LIMITS.max}
            onZoom={changeZoom}
          />
        </div>
      )}
    </section>
  );
}
