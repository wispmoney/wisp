import {IMPORT_REMINDER_ERROR_COPY, INVALID_REQUEST_CODE} from '@wisp/contracts';
import {useState} from 'react';

import {Button, ButtonLink, InlineLink, TextLink} from '@/components/core/button';
import {FormMessage} from '@/components/core/form-message';
import {useTurnOffReminderByLink} from '@/features/notifications/api/use-import-reminders';
import {OFFICIAL_ADDRESSES_ID} from '@/features/support/constants';
import {errorCode} from '@/utils/api';

import {accessFailure, accessFailureRoom} from '../utils/access-failure';
import {AccessLinks, AccessPage} from './access-page';

const TURN_OFF_FAILED = "Couldn't turn off the reminder.";
const TURN_OFF_ROOM = accessFailureRoom(TURN_OFF_FAILED);

export function ReminderOffPage() {
  // https://www.rfc-editor.org/rfc/rfc3986#section-3.5: a browser never sends the fragment after `#` to the server.
  const [token] = useState(() => window.location.hash.slice(1));
  const {mutate, isPending, isSuccess, error} = useTurnOffReminderByLink();
  const officialAddresses = (
    <AccessLinks>
      <TextLink to='/help' hash={OFFICIAL_ADDRESSES_ID}>
        Official addresses
      </TextLink>
    </AccessLinks>
  );

  if (!token || errorCode(error, ['reminder_link_invalid', INVALID_REQUEST_CODE])) {
    const {title, description} = IMPORT_REMINDER_ERROR_COPY.reminder_link_invalid;
    return (
      <AccessPage title={title} intro={<p>{description}</p>}>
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
          <p>
            It won&apos;t email you again. You can turn it back on in{' '}
            <InlineLink to='/settings/notifications'>Notifications</InlineLink>.
          </p>
        }
      >
        {officialAddresses}
      </AccessPage>
    );

  return (
    <AccessPage
      title='Turn off this reminder?'
      intro={
        <p>
          This is the import reminder for the account named in the email. Reminders for your other
          accounts stay on.
        </p>
      }
    >
      <FormMessage
        message={error && !isPending ? accessFailure(error, TURN_OFF_FAILED) : null}
        room={TURN_OFF_ROOM}
      />
      <Button
        busy={isPending}
        busyLabel='Turning off…'
        failed={error !== null}
        onClick={() => mutate(token)}
      >
        Turn off reminders
      </Button>
      {officialAddresses}
    </AccessPage>
  );
}
