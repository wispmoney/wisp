import {type ReactNode, useContext, useLayoutEffect, useRef} from 'react';

import {moveIn} from '@/components/core/move-in';
import {hasBrowserMovedPage} from '@/utils/browser-moved-page';
import {cn} from '@/utils/cn';
import {guardsOpenedStep} from '@/utils/double-press';

import {PageStepContext} from './page-step-context';

export function PageMovement({className, children}: {className?: string; children: ReactNode}) {
  const step = useContext(PageStepContext);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!step.way || !box.current) return;
    guardsOpenedStep();
    const isStepMoving = box.current.closest('[data-step]')?.getAnimations().length;
    if (!hasBrowserMovedPage() && !isStepMoving) return moveIn(box.current, step.way);
  }, [step]);
  return (
    <div ref={box} data-page-movement='' className={cn('min-w-0', className)}>
      {children}
    </div>
  );
}
