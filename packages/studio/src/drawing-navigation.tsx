import {
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  sceneDisplayText,
  layerStates,
  visibleBounds,
  type Camera,
  type Scene,
  type Size,
  type Point,
} from '@koxora/editor-core';
import type { Page } from '@koxora/project';
import { translate, type MessageKey } from '@koxora/i18n';
import './drawing-navigation.css';

export function DrawingNavigation({
  page,
  scene,
  locale,
  selected,
  pick,
  showCode,
  fit,
  minimap,
  toggle,
}: {
  page: Page;
  scene: Scene;
  locale: string;
  selected: string[];
  pick: (id: string, source: 'list' | 'search') => void;
  showCode: () => void;
  fit: () => void;
  minimap: boolean;
  toggle: () => void;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [query, search] = useState('');
  const [layer, filter] = useState('');
  const { layers, items } = useMemo(() => {
    const states = layerStates(page.layers);
    const layers = page.layers.filter((l) => states.get(l.id)?.visible);
    const byId = new Map(layers.map((l) => [l.id, l]));
    const visible = new Map(
      [...scene.nodes, ...scene.connections].map((n) => [n.id, n]),
    );
    const items = [...page.nodes, ...page.connections].flatMap((row, i) => {
      const group = byId.get(row.layerId);
      const item = visible.get(row.id);
      if (!group || !item) return [];
      const text =
        sceneDisplayText(item) ||
        ('kind' in item
          ? item.kind
          : translate(locale, 'diagram.connectionName'));
      const locked = !item.editable;
      return [
        {
          id: row.id,
          layer: group.id,
          locked,
          searchable: (text + ' ' + group.title)
            .normalize('NFKC')
            .toLocaleLowerCase(locale),
          name:
            translate(locale, 'diagram.nodeName', {
              index: i + 1,
              text: text.slice(0, 80),
            }) +
            ' · ' +
            group.title +
            (locked ? ' · ' + translate(locale, 'objects.locked') : ''),
        },
      ];
    });
    return { layers, items };
  }, [page.nodes, page.connections, page.layers, scene, locale]);
  const active = layers.some((l) => l.id === layer) ? layer : '';
  const matches = useMemo(() => {
    const words = query
      .normalize('NFKC')
      .toLocaleLowerCase(locale)
      .trim()
      .split(/\s+/u);
    return items.filter(
      (item) =>
        (!active || item.layer === active) &&
        words.every((part) => item.searchable.includes(part)),
    );
  }, [query, active, items, locale]);
  const options = useMemo(
    () =>
      matches.map((item) => (
        <option key={item.id} value={item.id} disabled={item.locked}>
          {item.name}
        </option>
      )),
    [matches],
  );
  return (
    <aside className="objects-panel" aria-label={t('format.objects')}>
      <input
        type="search"
        maxLength={128}
        placeholder={t('objects.search')}
        aria-label={t('objects.search')}
        value={query}
        onChange={(e) => search(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            search('');
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            const first = matches.find((item) => !item.locked);
            if (first) {
              e.preventDefault();
              pick(first.id, 'search');
            }
          }
        }}
      />
      <select
        aria-label={t('objects.layers')}
        value={active}
        onChange={(e) => filter(e.currentTarget.value)}
      >
        <option value="">{t('objects.layers')}</option>
        {layers.map((l) => (
          <option key={l.id} value={l.id}>
            {l.title}
          </option>
        ))}
      </select>
      <label className="element-picker">
        <select
          aria-label={t('diagram.target')}
          defaultValue=""
          onChange={(e) => {
            const id = e.currentTarget.value;
            e.currentTarget.value = '';
            if (id) pick(id, 'list');
          }}
        >
          <option value="">
            {t('diagram.choose')} ({matches.length})
          </option>
          {options}
        </select>
      </label>
      <button
        className="button compact"
        type="button"
        onClick={fit}
        disabled={!selected.length}
      >
        {t('objects.fit')}
      </button>
      <button
        className="button compact"
        type="button"
        onClick={showCode}
        disabled={selected.length !== 1}
      >
        {t('objects.json')}
      </button>
      <button
        className="button compact"
        type="button"
        aria-pressed={minimap}
        onClick={toggle}
      >
        {t('objects.map')}
      </button>
    </aside>
  );
}

export type MinimapHandle = { update: (camera: Camera, size: Size) => void };
export function Minimap({
  scene,
  selected,
  locale,
  ref,
  move,
  close,
}: {
  scene: Scene;
  selected: string[];
  locale: string;
  ref: Ref<MinimapHandle>;
  move: (target: Point, relative: boolean) => void;
  close: () => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const viewport = useRef<SVGRectElement>(null);
  const t = (key: MessageKey) => translate(locale, key);
  const b = scene.bounds ?? { x: -200, y: -120, width: 400, height: 240 };
  const pad = Math.max(16, Math.max(b.width, b.height) * 0.05);
  // One cached path per kind. Only the viewport changes when panning.
  const paths = useMemo(() => {
    const shapes = new Map<string, string>();
    for (const n of scene.nodes) {
      const { x, y, width, height } = n.bounds;
      shapes.set(
        n.id,
        'M' + x + ' ' + y + 'h' + width + 'v' + height + 'h' + -width + 'Z',
      );
    }
    const edges = new Map(
      scene.connections.map((c) => [
        c.id,
        c.points.map(({ x, y }, i) => (i ? 'L' : 'M') + x + ' ' + y).join(''),
      ]),
    );
    return {
      shapes,
      edges,
      nodes: [...shapes.values()].join(''),
      lines: [...edges.values()].join(''),
    };
  }, [scene]);
  useImperativeHandle(
    ref,
    () => ({
      update(camera, size) {
        const box = visibleBounds(camera, size);
        for (const [key, value] of Object.entries(box))
          viewport.current?.setAttribute(key, String(value));
      },
    }),
    [],
  );
  return (
    <button
      type="button"
      className="drawing-minimap"
      aria-label={t('objects.mapHelp')}
      title={t('objects.mapHelp')}
      onKeyDown={(e) => {
        const dx =
          Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
        const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
        if (dx || dy) {
          e.preventDefault();
          e.stopPropagation();
          move({ x: dx, y: dy }, true);
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
      onClick={(e) => {
        const matrix = svg.current?.getScreenCTM();
        if (e.detail && matrix) {
          const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(
            matrix.inverse(),
          );
          if (Number.isFinite(x) && Number.isFinite(y))
            move(
              {
                x: Math.max(b.x, Math.min(b.x + b.width, x)),
                y: Math.max(b.y, Math.min(b.y + b.height, y)),
              },
              false,
            );
        } else move({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, false);
      }}
    >
      <svg
        ref={svg}
        aria-hidden="true"
        viewBox={[
          b.x - pad,
          b.y - pad,
          b.width + pad * 2,
          b.height + pad * 2,
        ].join(' ')}
      >
        <path
          d={paths.lines}
          fill="none"
          stroke="var(--muted)"
          vectorEffect="non-scaling-stroke"
        />
        <path d={paths.nodes} fill="var(--muted)" fillOpacity=".55" />
        <path
          d={selected
            .map((id) => paths.shapes.get(id) ?? paths.edges.get(id))
            .join('')}
          fill="var(--accent)"
          stroke="var(--accent)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        <rect
          ref={viewport}
          fill="var(--accent)"
          fillOpacity=".12"
          stroke="var(--accent)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </button>
  );
}
