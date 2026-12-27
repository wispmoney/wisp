import type {ReactNode} from 'react';

import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';

export function SettingsFormActions({
  failure,
  children,
}: {
  failure?: FailureInPlace;
  children: ReactNode;
}) {
  return (
    <div className='grid gap-2'>
      {failure && (
        <div className='text-copy text-balance'>
          <FailingLine failure={failure}>{null}</FailingLine>
        </div>
      )}
      <div className='flex flex-col gap-2 pt-1 md:flex-row-reverse md:justify-start'>
        {children}
      </div>
    </div>
  );
}
