import type {ReactNode} from 'react';
import {createPortal} from 'react-dom';

import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';

import {useSettingsFormFoot} from './use-settings-form';

export function SettingsFormActions({
  failure,
  line = null,
  children,
}: {
  failure?: FailureInPlace;
  line?: ReactNode;
  children: ReactNode;
}) {
  const {foot} = useSettingsFormFoot();
  return (
    foot &&
    createPortal(
      <div className='grid grid-cols-1 gap-2 font-text'>
        {failure && (
          <div className='text-copy text-balance text-ink-soft'>
            <FailingLine failure={failure}>{line}</FailingLine>
          </div>
        )}
        <div className='flex flex-col gap-2 md:flex-row-reverse md:*:only:w-full'>{children}</div>
      </div>,
      foot,
    )
  );
}
