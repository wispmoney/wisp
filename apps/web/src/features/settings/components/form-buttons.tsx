import type {ComponentProps, ReactNode} from 'react';

import type {FailureInPlace} from '@/components/core/gives-way';
import {CommitButton} from '@/components/shared/commit-button';

import {SettingsFormActions} from './settings-form-actions';

type FormButtonsProps = {
  failure: FailureInPlace;
  line?: ReactNode;
  busy: boolean;
  busyLabel: string;
  submit: string;
  action?: ComponentProps<typeof CommitButton>['action'];
  negative?: boolean;
};

export function FormButtons({
  failure,
  line,
  busy,
  busyLabel,
  submit,
  action,
  negative,
}: FormButtonsProps) {
  return (
    <SettingsFormActions failure={failure} line={line}>
      <CommitButton
        type='submit'
        action={action}
        negative={negative}
        busy={busy}
        busyLabel={busyLabel}
        failure={null}
      >
        {failure.text === undefined ? submit : 'Try again'}
      </CommitButton>
    </SettingsFormActions>
  );
}
