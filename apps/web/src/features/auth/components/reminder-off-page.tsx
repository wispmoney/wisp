import {IMPORT_REMINDER_ERROR_COPY, INVALID_REQUEST_CODE} from '@wisp/contracts';
import {useState} from 'react';

import {Button, ButtonLink, InlineLink, TextLink} from '@/components/core/button';
import {StepForm, StepLinks} from '@/components/core/step-form';
import {useTurnOffReminderByLink} from '@/features/notifications/api/use-import-reminders';
import {OFFICIAL_ADDRESSES_ID} from '@/features/support/constants';
import {errorCode} from '@/utils/api';

import {accessFailure} from '../utils/access-failure';
import {AccessPage} from './access-page';

const TURN_OFF_FAILED = "Couldn't turn off the reminder.";

export function ReminderOffPage() {
  // https://www.rfc-editor.org/rfc/rfc3986#section-3.5: a browser never sends the fragment after `#` to the server.
  const [token] = useState(() => window.location.hash.slice(1));
  const {mutate, isPending, isSuccess, error} = useTurnOffReminderByLink();
  const officialAddresses = (
    <StepLinks isAlone={isSuccess}>
      <TextLink to='/help' hash={OFFICIAL_ADDRESSES_ID}>
        Official addresses
      </TextLink>
    </StepLinks>
  );

  if (!token || errorCode(error, ['reminder_link_invalid', INVALID_REQUEST_CODE])) {
    const {title, description} = IMPORT_REMINDER_ERROR_COPY.reminder_link_invalid;
    return (
      <AccessPage title={title} intro={description}>
        <ButtonLink to='/settings/notifications'>Open Notifications</ButtonLink>
        {officialAddresses}
      </AccessPage>
    );
  }

  if (isSuccess)
    return (
      <AccessPage
        title='The reminder is off'
        intro={
          <>
            It won&apos;t email you again. You can turn it back on in{' '}
            <InlineLink to='/settings/notifications'>Notifications</InlineLink>.
          </>
        }
      >
        {officialAddresses}
      </AccessPage>
    );

  return (
    <AccessPage
      title='Turn off this reminder?'
      intro={
        <>
          This is the import reminder for the account named in the email. Reminders for your other
          accounts stay on.
        </>
      }
    >
      <StepForm
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPending) mutate(token);
        }}
        message={error && !isPending ? accessFailure(error, TURN_OFF_FAILED) : null}
        action={
          <Button type='submit' busy={isPending} busyLabel='Turning off…' failed={error !== null}>
            Turn off reminder
          </Button>
        }
      />
      {officialAddresses}
    </AccessPage>
  );
}
