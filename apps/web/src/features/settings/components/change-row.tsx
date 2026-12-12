import type {MouseEvent, ReactNode, Ref} from 'react';

import {PropertyRow} from '@/components/shared/property-list';
import {TextAction} from '@/components/shared/text-action';

type ChangeRowProps = {
  id?: string;
  label: string;
  children: ReactNode;
  /** The button's text, by default "Change". */
  action?: string;
  /** The button's accessible name, by default "Change" and the label. */
  actionLabel?: string;
  actionRef?: Ref<HTMLButtonElement>;
  onChange: (event: MouseEvent<HTMLButtonElement>) => void;
  'data-testid'?: string;
};

/** A setting's label and value, with the action that changes it at the end, opening its form inside Settings. */
export function ChangeRow({
  id,
  label,
  children,
  action = 'Change',
  actionLabel = `Change ${label.toLowerCase()}`,
  actionRef,
  onChange,
  'data-testid': testId,
}: ChangeRowProps) {
  return (
    <PropertyRow id={id} label={label}>
      <div className='flex min-w-0 items-baseline gap-2'>
        <span className='min-w-0 flex-1'>{children}</span>
        <TextAction
          ref={actionRef}
          className='-mr-2 shrink-0'
          aria-label={actionLabel}
          onClick={onChange}
          data-testid={testId}
        >
          {action}
        </TextAction>
      </div>
    </PropertyRow>
  );
}
