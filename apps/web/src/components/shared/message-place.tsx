import {type ReactNode, use, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {PageStatus, pageHeading} from './page-status';

export function MessagePlace({className, children}: {className?: string; children: ReactNode}) {
  const {takeLeft, placeForFocus} = use(PageStatus)!;
  const place = useRef<HTMLDivElement>(null);
  const hasMessage = Boolean(children);
  useLayoutEffect(() => {
    const left = takeLeft();
    if (!left) return;
    if (left.hadFocus) (hasMessage ? placeForFocus() : pageHeading())?.focus({preventScroll: true});
    if (hasMessage) return;
    const folding = document.createElement('div');
    folding.inert = true;
    folding.ariaHidden = 'true';
    folding.className = 'folds-away';
    folding.style.setProperty('--folds-from', `${left.height}px`);
    folding.append(left.copy);
    folding.addEventListener('animationend', ({target}) => {
      if (target === folding) folding.remove();
    });
    place.current!.append(folding);
    return () => folding.remove();
  }, [hasMessage, takeLeft, placeForFocus]);
  return (
    <div ref={place} data-message-place=''>
      {hasMessage && <ShownMessage className={className}>{children}</ShownMessage>}
    </div>
  );
}

function ShownMessage({className, children}: {className?: string; children: ReactNode}) {
  const {keepLeft, placeForFocus} = use(PageStatus)!;
  const own = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const hasFocus = () => own.current!.matches(':focus-within');
  useLayoutEffect(() => {
    if (!hadFocus.current || hasFocus()) return;
    hadFocus.current = false;
    placeForFocus()?.focus({preventScroll: true});
  });
  useLayoutEffect(() => {
    const message = own.current!;
    return () => {
      keepLeft({
        copy: message.cloneNode(true),
        height: message.offsetHeight,
        hadFocus: message.matches(':focus-within'),
      });
    };
  }, [keepLeft]);
  return (
    <div
      ref={own}
      className={cn('flow-root', className)}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onBlur={() => {
        hadFocus.current = hasFocus();
      }}
    >
      {children}
    </div>
  );
}
