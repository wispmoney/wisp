import type {ReactNode} from 'react';

import {FailingLine} from '@/components/core/gives-way';

type FormFailure = {
  text: string | null | undefined | false;
  room: readonly [string, ...string[]];
};

export function SettingsFormActions({
  failure,
  children,
}: {
  failure?: FormFailure;
  children: ReactNode;
}) {
  return (
    <div className='grid gap-2'>
      {failure && (
        <div className='text-copy text-pretty'>
          <FailingLine failure={{text: failure.text || undefined, room: failure.room}}>
            {null}
          </FailingLine>
        </div>
      )}
      <div className='flex flex-col gap-2 pt-1 md:flex-row-reverse md:justify-start'>
        {children}
      </div>
    </div>
  );
}
