import type {MouseEvent, ReactNode} from 'react';

import {PropertyRow} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';

type ChangeRowProps = {
  /** The row's search anchor (`SETTING_SEARCH_INDEX`). */
  id: string;
  label: string;
  children: ReactNode;
  onChange: (event: MouseEvent<HTMLButtonElement>) => void;
  'data-testid'?: string;
};

/** A setting's label and value, with "Change" at the end opening its form inside Settings. */
export function ChangeRow({id, label, children, onChange, 'data-testid': testId}: ChangeRowProps) {
  return (
    <PropertyRow id={id} label={label}>
      <div className='flex min-w-0 items-center gap-2'>
        <span className='min-w-0 flex-1'>{children}</span>
        <TextAction
          className='-mr-2 shrink-0'
          aria-label={`Change ${label.toLowerCase()}`}
          onClick={onChange}
          data-testid={testId}
        >
          Change
        </TextAction>
      </div>
    </PropertyRow>
  );
}
