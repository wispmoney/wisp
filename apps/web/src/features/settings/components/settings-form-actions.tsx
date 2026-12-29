import type {ReactNode} from 'react';
import {createPortal} from 'react-dom';

import {FailureAboveButton, type FailureInPlace} from '@/components/core/gives-way';

import {useSettingsFormFoot} from './use-settings-form';

export function SettingsFormActions({
  failure,
  children,
}: {
  failure?: FailureInPlace;
  children: ReactNode;
}) {
  const {foot} = useSettingsFormFoot();
  return (
    foot &&
    createPortal(
      <div className='grid grid-cols-1 gap-2 font-text'>
        {failure && <FailureAboveButton failure={failure} />}
        <div className='flex flex-col gap-2 md:flex-row-reverse md:*:only:w-full'>{children}</div>
      </div>,
      foot,
    )
  );
}
