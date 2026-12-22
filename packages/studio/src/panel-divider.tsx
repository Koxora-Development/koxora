import { useLayoutEffect, useRef, useState } from 'react';
import { translate } from '@koxora/i18n';
import './panel-divider.css';

import type { Edge } from './workspace-layout';
type Side = Edge | 'navigator' | 'navigator-y';
function preference(side: Side) {
  try {
    const value = Number(localStorage.getItem('koxora.panel.v1.' + side));
    if (Number.isFinite(value) && value >= 90 && value <= 1000) return value;
  } catch {
    /* Resizing also works when storage is disabled. */
  }
  return null;
}
export function PanelDivider({
  edge,
  locale,
  navigator = false,
  editor = false,
}: {
  edge: Edge;
  locale: string;
  navigator?: boolean;
  editor?: boolean;
}) {
  const vertical = edge === 'left' || edge === 'right';
  const side = navigator ? (vertical ? 'navigator' : 'navigator-y') : edge;
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => preference(side));
  const [size, setSize] = useState({ scale: 1, available: 0 });
  const drag = useRef<{
    x: number;
    start: number;
    id: number;
    previous: number | null;
  } | null>(null);
  const sign = () => (edge === 'left' || edge === 'top' ? 1 : -1);
  const property = '--' + side + (vertical ? '-width' : '-height');
  useLayoutEffect(() => {
    const panel = element.current!.parentElement!;
    const grid = panel.parentElement!;
    const measure = () => {
      const scale =
        parseFloat(getComputedStyle(grid).getPropertyValue('--ui-scale')) || 1;
      const available = vertical ? grid.clientWidth : grid.clientHeight;
      setSize((old) =>
        old.scale === scale && old.available === available
          ? old
          : { scale, available },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    observer.observe(panel);
    const changes = new MutationObserver(measure);
    changes.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    });
    measure();
    return () => {
      observer.disconnect();
      changes.disconnect();
    };
  }, [vertical]);
  const { scale, available } = size;
  const min = Math.round((vertical ? (navigator ? 180 : 265) : 105) * scale);
  const max = Math.max(
    min,
    Math.floor(
      Math.min(
        (navigator ? 560 : 940) * scale,
        available * (navigator ? 0.36 : vertical ? 0.63 : 0.45),
      ),
    ),
  );
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  const normal = !vertical
    ? Math.min(270 * scale, available * 0.32)
    : navigator
      ? 232 * scale
      : editor
        ? Math.min(590 * scale, Math.max(360 * scale, window.innerWidth * 0.32))
        : 360 * scale;
  const pixels = clamp(width === null ? normal : width * scale);
  useLayoutEffect(() => {
    const grid = element.current!.parentElement!.parentElement!;
    if (available) grid.style.setProperty(property, pixels + 'px');
    return () => {
      grid.style.removeProperty(property);
    };
  }, [available, pixels, property]);
  function save(next: number | null) {
    setWidth(next);
    try {
      if (next === null) localStorage.removeItem('koxora.panel.v1.' + side);
      else localStorage.setItem('koxora.panel.v1.' + side, String(next));
    } catch {
      /* The in-memory width remains usable. */
    }
  }
  function cancel() {
    if (!drag.current) return;
    setWidth(drag.current.previous);
    drag.current = null;
  }
  const label = translate(
    locale,
    navigator ? 'office.navigation' : 'office.inspector',
  );
  const help = translate(locale, 'panels.resize', { name: label });
  return (
    <div
      ref={element}
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={pixels}
      aria-description={help}
      title={help}
      tabIndex={0}
      className={'panel-divider ' + edge + '-divider'}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId,
          x: vertical ? event.clientX : event.clientY,
          start: pixels,
          previous: width,
        };
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.id === event.pointerId)
          setWidth(
            clamp(
              start.start +
                sign() * ((vertical ? event.clientX : event.clientY) - start.x),
            ) / scale,
          );
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        drag.current = null;
        if ((vertical ? event.clientX : event.clientY) !== start.x)
          save(
            clamp(
              start.start +
                sign() * ((vertical ? event.clientX : event.clientY) - start.x),
            ) / scale,
          );
        else setWidth(start.previous);
      }}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
      onDoubleClick={() => save(null)}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const step = sign() * scale * (event.shiftKey ? 32 : 8);
        switch (event.key) {
          case 'Escape':
            cancel();
            break;
          case vertical ? 'ArrowRight' : 'ArrowDown':
            save(clamp(pixels + step) / scale);
            break;
          case vertical ? 'ArrowLeft' : 'ArrowUp':
            save(clamp(pixels - step) / scale);
            break;
          case 'Home':
            save(min / scale);
            break;
          case 'End':
            save(max / scale);
            break;
          case 'Enter':
            save(null);
            break;
          default:
            return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}
