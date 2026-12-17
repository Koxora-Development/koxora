import { useLayoutEffect, useRef, type RefObject } from 'react';

function viewportBounds() {
  const viewport = window.visualViewport;
  return {
    left: (viewport?.offsetLeft ?? 0) + 8,
    top: (viewport?.offsetTop ?? 0) + 8,
    width: Math.max(1, (viewport?.width ?? window.innerWidth) - 16),
    height: Math.max(1, (viewport?.height ?? window.innerHeight) - 16),
  };
}

/** Measure the actual dialog after fonts, scale and content changes. Coordinates are CSS pixels. */
export function useFloatingWindow(
  ref: RefObject<HTMLDialogElement | null>,
  anchor: { x: number; y: number },
) {
  const desired = useRef({ x: anchor.x, y: anchor.y });
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    resizing: boolean;
    rect: DOMRect;
  } | null>(null);
  function place() {
    const el = ref.current;
    if (!el) return;
    const { left, top, width, height } = viewportBounds();
    el.style.maxWidth = `${width}px`;
    el.style.maxHeight = `${height}px`;
    const rect = el.getBoundingClientRect();
    const x = Math.max(
      left,
      Math.min(left + width - rect.width, desired.current.x),
    );
    const y = Math.max(
      top,
      Math.min(top + height - rect.height, desired.current.y),
    );
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    desired.current = { x, y };
  }
  function adjust(rect: DOMRect, resizing: boolean, dx: number, dy: number) {
    if (resizing) {
      const el = ref.current!;
      const { left, top, width, height } = viewportBounds();
      const maxWidth = left + width - desired.current.x;
      const maxHeight = top + height - desired.current.y;
      el.style.width = `${Math.min(maxWidth, Math.max(280, rect.width + dx))}px`;
      el.style.height = `${Math.min(maxHeight, Math.max(260, rect.height + dy))}px`;
      el.dataset.resized = 'true';
    } else {
      desired.current = { x: rect.left + dx, y: rect.top + dy };
    }
    place();
  }
  function finish(event: React.PointerEvent<HTMLElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    el.show();
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      const restore =
        el.contains(document.activeElement) ||
        document.activeElement === document.body;
      el.close();
      if (restore) previous?.focus();
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, []);
  return {
    onPointerDown(event: React.PointerEvent<HTMLElement>) {
      if (event.button !== 0 || drag.current) return;
      const target = event.target as Element;
      const resizing = !!target.closest('.floating-window-resize');
      // The rounded toolbar corners can expose the scrollable editor background.
      // Only a pointer in the scrollbar gutter belongs to the scroll container.
      const onScrollbar =
        target.matches('.rich-text-editor, .text-regions-editor') &&
        (event.nativeEvent.offsetX >= target.clientWidth ||
          event.nativeEvent.offsetY >= target.clientHeight);
      if (
        onScrollbar ||
        target.closest(
          'input, select, textarea, a, label, summary, .rich-text-host, [contenteditable], [role="textbox"], [data-no-drag]',
        ) ||
        (!resizing &&
          target.closest('button, [role="button"]') &&
          !target.closest('.floating-window-handle'))
      )
        return;
      event.preventDefault();
      drag.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        resizing,
        rect: ref.current!.getBoundingClientRect(),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: React.PointerEvent<HTMLElement>) {
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      adjust(
        current.rect,
        current.resizing,
        event.clientX - current.x,
        event.clientY - current.y,
      );
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
    onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
      const delta = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[event.key];
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      const step = event.shiftKey ? 40 : 10;
      adjust(
        ref.current!.getBoundingClientRect(),
        event.currentTarget.classList.contains('floating-window-resize'),
        delta[0] * step,
        delta[1] * step,
      );
    },
  };
}
