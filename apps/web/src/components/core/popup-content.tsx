import {type ReactNode, useEffect, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import type {PopupParts} from './popup-geometry';

const lengthOf = (styles: CSSStyleDeclaration, names: string[]) =>
  names.reduce((sum, name) => sum + (parseFloat(styles.getPropertyValue(name)) || 0), 0);

const heightOf = (part: HTMLElement | null) =>
  part ? part.offsetHeight + lengthOf(getComputedStyle(part), ['margin-top', 'margin-bottom']) : 0;

function partsOf(content: HTMLElement): PopupParts {
  const frame = getComputedStyle(content.parentElement!);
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
  };
}

type PopupContentProps = {
  whole: boolean;
  onParts: (parts: PopupParts) => void;
  className?: string;
  children: ReactNode;
};

export function PopupContent({whole, onParts, className, children}: PopupContentProps) {
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    onParts(partsOf(content.current!));
  }, [onParts, children]);
  useEffect(() => {
    const scroller = content.current!;
    if (!whole) return;
    const keepTypingInView = new ResizeObserver(() => {
      const field = scroller.querySelector('input:focus');
      const top = scroller.getBoundingClientRect().top;
      if (field && field.getBoundingClientRect().top > top) field.scrollIntoView({block: 'start'});
    });
    for (const sized of [scroller, ...scroller.children]) keepTypingInView.observe(sized);
    return () => keepTypingInView.disconnect();
  }, [whole]);
  return (
    <div
      ref={content}
      data-popup-content
      data-whole={whole || undefined}
      className={cn(
        'contents whole:flex whole:min-h-0 whole:scroll-py-focus-room whole:flex-col whole:overflow-y-auto whole:overscroll-contain',
        className,
      )}
    >
      {children}
    </div>
  );
}
