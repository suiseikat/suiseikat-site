export type ReaderSwipe = {
  dx: number; dy: number; maxY: number; elapsed: number; selected: boolean;
};

/** Ignore taps, vertical scrolling, long presses and text selection. */
export function readerSwipeDirection({ dx, dy, maxY, elapsed, selected }: ReaderSwipe): -1 | 1 | null {
  if (selected || elapsed > 900 || Math.abs(dx) < 48 || Math.abs(dx) <= Math.max(Math.abs(dy), maxY) * 1.4) return null;
  return dx < 0 ? 1 : -1;
}

/** Bind separately inside EPUB iframes: pointer events do not cross document boundaries. */
export function bindReaderSwipe(root: Document | HTMLElement, enabled: () => boolean, turn: (direction: -1 | 1) => void) {
  const doc = root.nodeType === 9 ? root as Document : (root as HTMLElement).ownerDocument;
  let start: { id: number; x: number; y: number; at: number; maxY: number } | null = null;
  let suppressClickUntil = 0;
  const selected = () => Boolean(doc.getSelection()?.toString());
  const down = (event: Event) => {
    const pointer = event as PointerEvent;
    if (!pointer.isPrimary) { start = null; return; }
    const target = pointer.target as HTMLElement | null;
    if (!enabled() || pointer.button !== 0 || selected() ||
      (target?.closest?.('a,button,input,select,textarea,[contenteditable="true"]') && !target.closest('.reader-page-zone'))) return;
    start = { id: pointer.pointerId, x: pointer.clientX, y: pointer.clientY, at: Date.now(), maxY: 0 };
    // Touch capture keeps a swipe that ends outside the iframe/edge button intact.
    if (pointer.pointerType === 'touch') {
      try { target?.setPointerCapture?.(pointer.pointerId); } catch { /* detached view */ }
    }
  };
  const move = (event: Event) => {
    const pointer = event as PointerEvent;
    if (start?.id === pointer.pointerId) start.maxY = Math.max(start.maxY, Math.abs(pointer.clientY - start.y));
  };
  const up = (event: Event) => {
    const pointer = event as PointerEvent, origin = start;
    if (!origin || origin.id !== pointer.pointerId) return;
    start = null;
    if (!enabled()) return;
    const direction = readerSwipeDirection({ dx: pointer.clientX - origin.x, dy: pointer.clientY - origin.y,
      maxY: origin.maxY, elapsed: Date.now() - origin.at, selected: selected() });
    if (direction === null) return;
    suppressClickUntil = Date.now() + 650;
    turn(direction);
  };
  const cancel = () => { start = null; };
  const click = (event: Event) => {
    // A completed swipe must not also activate an edge button or hide the toolbar.
    if ((event as MouseEvent).detail > 0 && Date.now() < suppressClickUntil) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  };
  const drag = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (enabled() && target?.tagName === 'IMG' && !target.closest('a')) event.preventDefault();
  };
  const bindings = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel],
    ['click', click], ['dragstart', drag]] as const;
  for (const [name, listener] of bindings) root.addEventListener(name, listener, { capture: true });
  return () => { start = null; for (const [name, listener] of bindings) root.removeEventListener(name, listener, { capture: true }); };
}
