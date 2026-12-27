import {useCallback, useEffect, useRef} from 'react';

import {isInNotices} from '@/components/core/notice';
import {isHeldKey} from '@/utils/is-held-key';

const closeByContent = new WeakMap<Element, () => void>();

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
    if (isHeldKey(event) || isInNotices(event.target)) return event.preventDefault();
    if (contentRef.current?.querySelector('[data-layer]')) return event.preventDefault();
    const open = document.querySelectorAll('[role="dialog"][data-state="open"]');
    const topmost = open[open.length - 1];
    if (!topmost || topmost === contentRef.current) return;
    event.preventDefault();
    closeByContent.get(topmost)?.();
  }, []);
  return [ref, onEscapeKeyDown] as const;
}
