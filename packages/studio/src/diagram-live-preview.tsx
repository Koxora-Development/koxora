import {
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { translate, type MessageKey } from '@koxora/i18n';
import { Icon } from '@koxora/ui';
import {
  ZOOM_LIMITS,
  clampZoom,
  type Bounds,
  type Point,
  type Scene,
} from '@koxora/editor-core';
import { ZoomControls, type ZoomHandler } from './zoom-controls';
import { renderStaticScene } from './svg-renderer';

export interface PreviewHighlight {
  id: string;
  bounds: Bounds;
  path?: string;
  strokeWidth?: number;
  labelPoint?: Point;
}

export function DiagramLivePreview({
  zoomRef,
  locale,
  scene,
  stale,
  highlight,
  onFit,
  outlineExternalLabels = false,
}: {
  zoomRef: Ref<ZoomHandler>;
  locale: string;
  scene: Scene | null;
  stale: boolean;
  highlight?: PreviewHighlight;
  onFit?: () => void;
  outlineExternalLabels?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drawing = useRef<SVGGElement>(null);
  const halo = useRef<SVGPathElement>(null);
  const embedded = !!zoomRef;
  const [{ zoom, target }, setView] = useState({
    zoom: 1,
    target: highlight?.id,
  });
  const setZoom = (value: number) =>
    setView({ zoom: value, target: highlight?.id });
  if (target !== highlight?.id) setZoom(1);
  const [scale, setScale] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const level = scale ?? fit;
  const box = highlight?.bounds ?? scene?.bounds;
  const margin = highlight
    ? Math.max(
        32,
        Math.max(highlight.bounds.width, highlight.bounds.height) * 0.22,
      )
    : 36;
  const inset = margin * 0.2;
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
    if (!root || !scene?.bounds) {
      drawing.current?.replaceChildren();
      return;
    }
    const { width, height } = scene.bounds;
    drawing.current?.replaceChildren(
      renderStaticScene(scene, locale, { outlineExternalLabels }),
    );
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
  }, [scene, locale, embedded, outlineExternalLabels]);
  // Reframe the existing drawing without rebuilding or changing its objects.
  useLayoutEffect(() => {
    if (embedded) return;
    const viewport = svg.current?.parentElement;
    if (!viewport) return;
    if (highlight) {
      // Cable bounds reserve space for wrapped text. Its center can be far
      // from the actual route, so zoom toward the label on the path.
      const { x, y, width, height } = highlight.bounds;
      const center = highlight.labelPoint ?? {
        x: x + width / 2,
        y: y + height / 2,
      };
      const centerTarget = () => {
        const matrix = svg.current?.getScreenCTM();
        if (!matrix) return;
        // The highlight sits behind the cable. Keep five CSS pixels visible
        // on either side, including when a thick cable is magnified.
        if (halo.current) {
          const stroke =
            (highlight.strokeWidth ?? 0) * Math.hypot(matrix.a, matrix.b);
          halo.current.style.strokeWidth = String(stroke + 10);
        }
        const point = new DOMPoint(center.x, center.y).matrixTransform(matrix);
        const area = viewport.getBoundingClientRect();
        viewport.scrollBy(
          point.x - area.x - viewport.clientWidth / 2,
          point.y - area.y - viewport.clientHeight / 2,
        );
      };
      centerTarget();
      viewport.parentElement?.scrollIntoView({ block: 'nearest' });
      const observer = new ResizeObserver(centerTarget);
      observer.observe(viewport);
      return () => observer.disconnect();
    } else if (zoom === 1) viewport.scrollTo(0, 0);
  }, [highlight, embedded, zoom]);
  return (
    <section className="source-preview" aria-label={t('source.live')}>
      <div className="source-preview-tools">
        <span
          className={stale ? 'source-stale' : ''}
          aria-live={highlight ? 'polite' : undefined}
        >
          {highlight ? (
            <bdi title={highlight.id}>{highlight.id}</bdi>
          ) : stale ? (
            t('source.stale')
          ) : (
            t('source.live')
          )}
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
              onClick={() => {
                setZoom(1);
                onFit?.();
              }}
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
            viewBox={
              box
                ? [
                    box.x - margin,
                    box.y - margin,
                    box.width + 2 * margin,
                    box.height + 2 * margin,
                  ].join(' ')
                : undefined
            }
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
          >
            {highlight?.path && (
              <path
                ref={halo}
                d={highlight.path}
                aria-hidden="true"
                className="source-highlight"
                fill="none"
                pointerEvents="none"
                vectorEffect="non-scaling-stroke"
              />
            )}
            <g ref={drawing} />
            {highlight && !highlight.path && box && (
              <rect
                aria-hidden="true"
                className="source-highlight"
                fill="none"
                pointerEvents="none"
                x={box.x - inset}
                y={box.y - inset}
                width={box.width + 2 * inset}
                height={box.height + 2 * inset}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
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
