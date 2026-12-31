import type {ComponentProps} from 'react';

import type {FailureInPlace} from '@/components/core/gives-way';
import {CommitButton} from '@/components/shared/commit-button';

import {SettingsFormActions} from './settings-form-actions';
import {useSettingsFormFoot} from './use-settings-form';

type FormButtonsProps = {
  failure: FailureInPlace;
  busy: boolean;
  busyLabel: string;
  submit: string;
  retry?: string;
  action?: ComponentProps<typeof CommitButton>['action'];
  negative?: boolean;
};

export function FormButtons({
  failure,
  busy,
  busyLabel,
  submit,
  retry = 'Try again',
  action,
  negative,
}: FormButtonsProps) {
  const {formId} = useSettingsFormFoot();
  return (
    <SettingsFormActions failure={failure}>
      <CommitButton
        type='submit'
        form={formId}
        action={action}
        negative={negative}
        busy={busy}
        busyLabel={busyLabel}
        failure={null}
      >
        {failure.text === undefined ? submit : retry}
      </CommitButton>
    </SettingsFormActions>
  );
}
