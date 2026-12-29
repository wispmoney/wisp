import type {ReactNode} from 'react';

import {GroupHeading} from '@/components/core/group-heading';

import {MarkColumn} from './mark-column';

export function BankHeading({
  mark,
  name,
  nameId,
  detail,
  value,
}: {
  mark: ReactNode;
  name: ReactNode;
  nameId?: string;
  detail?: ReactNode;
  value?: ReactNode;
}) {
  return (
    <GroupHeading
      title={
        <span className='flex items-center gap-row-gap py-1.5'>
          <MarkColumn className='-mt-display-top'>{mark}</MarkColumn>
          <span className='min-w-0'>
            <span id={nameId} className='block'>
              {name}
            </span>
            {detail && <span className='block font-text text-detail text-ink-quiet'>{detail}</span>}
          </span>
        </span>
      }
      value={value}
    />
  );
}
