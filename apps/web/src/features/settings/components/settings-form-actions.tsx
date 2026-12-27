import type {ReactNode} from 'react';

import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';

export function SettingsFormActions({
  failure,
  line = null,
  children,
}: {
  failure?: FailureInPlace;
  line?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className='grid grid-cols-1 gap-2'>
      {failure && (
        <div className='text-copy text-balance text-ink-soft'>
          <FailingLine failure={failure}>{line}</FailingLine>
        </div>
      )}
      <div className='flex flex-col gap-2 pt-1 md:flex-row-reverse md:justify-start'>
        {children}
      </div>
    </div>
  );
}
