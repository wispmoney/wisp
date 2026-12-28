import type {ComponentProps, ReactNode} from 'react';

import {Button} from '@/components/core/button';
import type {FailureInPlace} from '@/components/core/gives-way';
import {WidestLabel} from '@/components/core/widest-label';
import {CommitButton} from '@/components/shared/commit-button';

import {SettingsFormActions} from './settings-form-actions';

type FormButtonsProps = {
  failure: FailureInPlace;
  line: ReactNode;
  busy: boolean;
  busyLabel: string;
  submit: string;
  action?: ComponentProps<typeof CommitButton>['action'];
  negative?: boolean;
  leave?: string;
  leaveLocked?: boolean;
  onLeave: () => void;
};

export function FormButtons({
  failure,
  line,
  busy,
  busyLabel,
  submit,
  action,
  negative,
  leave = 'Cancel',
  leaveLocked = false,
  onLeave,
}: FormButtonsProps) {
  return (
    <SettingsFormActions failure={failure} line={line}>
      <CommitButton
        type='submit'
        action={action}
        negative={negative}
        className='wide:flex-1'
        busy={busy}
        busyLabel={busyLabel}
        failure={null}
      >
        {failure.text === undefined ? submit : 'Try again'}
      </CommitButton>
      <Button variant='text' className='self-center' locked={leaveLocked} onClick={onLeave}>
        <WidestLabel labels={['Cancel', 'Close']} className='justify-items-center'>
          {leave}
        </WidestLabel>
      </Button>
    </SettingsFormActions>
  );
}
