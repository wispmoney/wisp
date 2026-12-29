import {type ReactNode, useEffect, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {EdgeFades} from './edge-fades';
import type {PopupParts} from './popup-geometry';

const lengthOf = (styles: CSSStyleDeclaration, names: string[]) =>
  names.reduce((sum, name) => sum + (parseFloat(styles.getPropertyValue(name)) || 0), 0);

const heightOf = (part: HTMLElement | null) =>
  part ? part.offsetHeight + lengthOf(getComputedStyle(part), ['margin-top', 'margin-bottom']) : 0;

const popupAround = (content: HTMLElement) => content.closest<HTMLElement>('[data-layer]')!;

const hiddenIn = (scroller: Element) => scroller.scrollHeight - scroller.clientHeight;

function listHeight(content: HTMLElement) {
  if (!content.querySelector('[data-search-list]')) return 0;
  if (content.querySelector('[data-fills]')) return Infinity;
  const scrollers = [
    content,
    ...content.querySelectorAll('[data-popup-body], [data-popup-body] > *'),
  ];
  return popupAround(content).offsetHeight + Math.max(...scrollers.map(hiddenIn));
}

function partsOf(content: HTMLElement): PopupParts {
  const frame = getComputedStyle(popupAround(content));
  return {
    header: heightOf(content.querySelector(':scope > header')),
    footer: heightOf(content.querySelector(':scope > footer')),
    row: lengthOf(getComputedStyle(document.documentElement), ['--spacing-choice']),
    frame: lengthOf(frame, [
      'padding-top',
      'padding-bottom',
      'border-top-width',
      'border-bottom-width',
    ]),
    list: listHeight(content),
  };
}

type PopupContentProps = {
  whole: boolean;
  onParts: ((parts: PopupParts) => void) | undefined;
  className?: string;
  children: ReactNode;
};

export function PopupContent({whole, onParts, className, children}: PopupContentProps) {
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    onParts?.(partsOf(content.current!));
  }, [onParts, children]);
  useEffect(() => {
    const foot = content.current!.querySelector(':scope > footer');
    if (!onParts || !foot) return;
    const sizes = new ResizeObserver(() => onParts(partsOf(content.current!)));
    sizes.observe(foot);
    return () => sizes.disconnect();
  }, [onParts]);
  const wasWhole = useRef(whole);
  useEffect(() => {
    const scroller = content.current!;
    const isPinnedAgain = wasWhole.current && !whole;
    wasWhole.current = whole;
    if (isPinnedAgain) scroller.querySelector('input:focus')?.scrollIntoView({block: 'nearest'});
    if (!whole) return;
    const keepTypingInView = () => {
      const field = scroller.querySelector('input:focus');
      const top = scroller.getBoundingClientRect().top;
      if (field && field.getBoundingClientRect().top > top) field.scrollIntoView({block: 'start'});
    };
    // Base UI: scrolls a searched list back to its top at every letter.
    const afterLetter = () => requestAnimationFrame(keepTypingInView);
    const sizes = new ResizeObserver(keepTypingInView);
    scroller.addEventListener('input', afterLetter);
    for (const sized of [scroller, ...scroller.children]) sizes.observe(sized);
    return () => {
      sizes.disconnect();
      scroller.removeEventListener('input', afterLetter);
    };
  }, [whole]);
  return (
    <div
      data-whole={whole || undefined}
      className={cn(
        'contents whole:relative whole:isolate whole:-mx-(--popup-bleed) whole:flex whole:min-h-0 whole:flex-col',
        className,
      )}
    >
      <div
        ref={content}
        data-popup-content
        className='contents whole:flex whole:min-h-0 whole:fade-room whole:flex-col whole:overflow-y-auto whole:overscroll-contain whole:px-(--popup-bleed)'
      >
        {children}
      </div>
      <EdgeFades scroller={content} />
    </div>
  );
}
