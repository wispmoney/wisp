import {useCallback, useEffect, useRef} from 'react';

import {isInNotices} from '@/components/core/notice';
import {olderDialogOver, topmostOlderDialog} from '@/components/core/page-marks';

const closeByContent = new WeakMap<Element, () => void>();

export function closeOlderDialogOver(layer: Element) {
  const dialog = olderDialogOver(layer);
  if (dialog) closeByContent.get(dialog)?.();
  return dialog !== undefined;
}

// Radix: hands its Escape listener to a dialog opened over another one a render later.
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
    if (isInNotices(event.target)) return event.preventDefault();
    if (contentRef.current?.querySelector('[data-layer]')) return event.preventDefault();
    const topmost = topmostOlderDialog();
    if (!topmost || topmost === contentRef.current) return;
    event.preventDefault();
    closeByContent.get(topmost)?.();
  }, []);
  return [ref, onEscapeKeyDown] as const;
}
