import {type ReactNode, useState} from 'react';

import {cn} from '@/utils/cn';

type StepMovementProps = {step: string; className?: string; children: ReactNode};

export function StepMovement({step, className, children}: StepMovementProps) {
  const [first, setFirst] = useState<string | null>(step);
  if (first !== null && first !== step) setFirst(null);
  return (
    <div
      key={step}
      data-step
      className={cn(
        first === null &&
          'motion-safe:animate-in motion-safe:duration-change motion-safe:fade-in motion-safe:slide-in-from-right-3',
        className,
      )}
    >
      {children}
    </div>
  );
}
