import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

interface Drag {
  id: string;
  startY: number;
  startIndex: number;
  /** Row rectangles in their original order, measured when the drag began. */
  rects: DOMRect[];
  ids: string[];
  order: string[];
}

/**
 * Drag-and-drop sorting for a vertical list with one handle per row. The grabbed row follows the
 * pointer while the others make room and glide aside; the new order is committed on release.
 * Escape cancels; with the handle focused, the arrow keys move the row by one place.
 */
export function useDragOrder(order: string[], onCommit: (next: string[]) => void) {
  const [drag, setDrag] = useState<{ id: string; order: string[]; offset: number } | null>(null);
  const live = useRef<Drag | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const tops = useRef(new Map<string, number>());
  const refocus = useRef<string | null>(null);
  const shown = drag ? drag.order : order;

  const setRow = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) rows.current.set(id, el);
      else rows.current.delete(id);
    },
    [],
  );

  // Other rows glide to their new place instead of jumping (FLIP); keyboard focus follows its row.
  useLayoutEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const id of shown) {
      const el = rows.current.get(id);
      if (!el) continue;
      const now = el.offsetTop;
      const before = tops.current.get(id);
      if (!reduced && before !== undefined && before !== now && id !== drag?.id) {
        el.animate([{ transform: `translateY(${before - now}px)` }, { transform: 'none' }], {
          duration: 200,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });
      }
      tops.current.set(id, now);
    }
    if (refocus.current) {
      rows.current.get(refocus.current)?.querySelector<HTMLElement>('[data-grip]')?.focus();
      refocus.current = null;
    }
  });

  const cancel = useCallback(() => {
    live.current = null;
    setDrag(null);
  }, []);

  useEffect(() => {
    if (!drag) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drag, cancel]);

  function start(id: string, event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || order.length < 2) return;
    event.preventDefault();
    const rects = order.map((x) => (rows.current.get(x) as HTMLElement).getBoundingClientRect());
    live.current = {
      id,
      startY: event.clientY,
      startIndex: order.indexOf(id),
      rects,
      ids: order,
      order,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ id, order, offset: 0 });
  }

  function move(event: PointerEvent<HTMLElement>) {
    const d = live.current;
    if (!d) return;
    const dy = event.clientY - d.startY;
    const startRect = d.rects[d.startIndex] as DOMRect;
    const centre = startRect.top + startRect.height / 2 + dy;
    let target = d.rects.findIndex((r) => centre < r.bottom);
    if (target === -1) target = d.rects.length - 1;
    const next = d.ids.filter((x) => x !== d.id);
    next.splice(target, 0, d.id);
    d.order = next;
    const offset = dy - ((d.rects[target] as DOMRect).top - startRect.top);
    setDrag({ id: d.id, order: next, offset });
  }

  function end() {
    const d = live.current;
    live.current = null;
    setDrag(null);
    if (d && d.order.join() !== d.ids.join()) onCommit(d.order);
  }

  function key(id: string, event: KeyboardEvent<HTMLElement>) {
    const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const index = order.indexOf(id);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    next.splice(index, 1);
    next.splice(target, 0, id);
    refocus.current = id;
    onCommit(next);
  }

  return {
    /** The order to render: the live preview while dragging, else the real one. */
    shown,
    dragId: drag?.id ?? null,
    offset: drag?.offset ?? 0,
    setRow,
    gripProps: (id: string) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => start(id, event),
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: cancel,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => key(id, event),
    }),
  };
}
