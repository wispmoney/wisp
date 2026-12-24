import {Link, createFileRoute} from '@tanstack/react-router';
import {IMPORT_REMINDER_ERROR_COPY, INVALID_REQUEST_CODE, errorMessage} from '@wisp/contracts';
import {useEffect, useRef, useState} from 'react';

import {TEXT_LINK} from '@/components/shared/text-link';
import {Button} from '@/components/ui/button';
import {AuthLayout} from '@/features/auth/components/auth-layout';
import {useTurnOffReminderByLink} from '@/features/notifications/api/use-import-reminders';
import {errorCode} from '@/utils/api';
import {pageHead} from '@/utils/page-title';

// https://www.rfc-editor.org/rfc/rfc3986#section-3.5: a browser never sends the fragment after `#` to the server.
export const Route = createFileRoute('/reminder-off')({
  component: ReminderOff,
  head: pageHead('Import reminder'),
});

function ReminderOff() {
  const [token] = useState(() => window.location.hash.slice(1));
  const turnOff = useTurnOffReminderByLink();
  const {mutate} = turnOff;
  const started = useRef(false);

  useEffect(() => {
    // React: StrictMode runs effects twice in development.
    if (started.current || !token) return;
    started.current = true;
    mutate(token);
  }, [mutate, token]);

  const linkBroken =
    !token ||
    errorCode(turnOff.error, ['reminder_link_invalid', INVALID_REQUEST_CODE]) !== undefined;
  const settings = (
    <Link to='/settings/notifications' className={TEXT_LINK}>
      Notifications
    </Link>
  );
  const outcome = () => {
    if (linkBroken)
      return (
        <>
          <p>{errorMessage(IMPORT_REMINDER_ERROR_COPY.reminder_link_invalid)}</p>
          <Button asChild>
            <Link to='/settings/notifications'>Open Notifications</Link>
          </Button>
        </>
      );
    if (turnOff.isSuccess)
      return (
        <p>
          The reminder is off, so it won&apos;t email you again. You can turn it back on in{' '}
          {settings}.
        </p>
      );
    if (turnOff.isError)
      return (
        <>
          <p>Couldn&apos;t turn off the reminder.</p>
          <Button onClick={() => mutate(token)}>Try again</Button>
        </>
      );
    return <p>Turning off the reminder…</p>;
  };

  return (
    <AuthLayout title='Import reminder' officialLink>
      <div role='status' className='space-y-3 text-body text-pretty'>
        {outcome()}
      </div>
    </AuthLayout>
  );
}
