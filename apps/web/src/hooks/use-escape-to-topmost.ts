import {useCallback, useEffect, useRef} from 'react';

/** How each open dialog closes, by its content element, so Escape can reach the dialog on top. */
const closeByContent = new WeakMap<Element, () => void>();

/**
 * Escape closes the dialog on top. Radix hands its Escape listener to a dialog opened over another one a render
 * later, so until then the dialog beneath gets the key; it closes the top one instead of itself and everything on it.
 * Every dialog that can sit under or over another passes both to its content as `ref` and `onEscapeKeyDown`.
 */
export function useEscapeToTopmost(close: () => void) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  const ref = useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    if (node) closeByContent.set(node, () => closeRef.current());
  }, []);
  const onEscapeKeyDown = useCallback((event: KeyboardEvent) => {
    const open = document.querySelectorAll('[role="dialog"][data-state="open"]');
    const topmost = open[open.length - 1];
    if (!topmost || topmost === contentRef.current) return;
    event.preventDefault();
    closeByContent.get(topmost)?.();
  }, []);
  return [ref, onEscapeKeyDown] as const;
}
