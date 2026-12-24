import {type ReactNode, useEffect, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';

const ROWS_IN_REACH = 2;

const lengthOf = (styles: CSSStyleDeclaration, names: string[]) =>
  names.reduce((sum, name) => sum + (parseFloat(styles.getPropertyValue(name)) || 0), 0);

function neededBy(content: HTMLElement) {
  const around = [...content.children].filter((part) => !part.matches('[data-popup-body]'));
  const heights = around.map(
    (part) =>
      (part as HTMLElement).offsetHeight +
      lengthOf(getComputedStyle(part), ['margin-top', 'margin-bottom']),
  );
  const frame = getComputedStyle(content.parentElement!);
  const row = lengthOf(getComputedStyle(document.documentElement), ['--spacing-choice']);
  return (
    heights.reduce((sum, height) => sum + height, 0) +
    lengthOf(frame, ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width']) +
    ROWS_IN_REACH * row
  );
}

type PopupContentProps = {
  room?: number;
  className?: string;
  children: ReactNode;
};

export function PopupContent({room, className, children}: PopupContentProps) {
  const content = useRef<HTMLDivElement>(null);
  const [whole, setWhole] = useState(false);
  useLayoutEffect(() => {
    setWhole(room !== undefined && room < neededBy(content.current!));
  }, [room, children]);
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
