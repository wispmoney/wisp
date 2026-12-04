import {Link, createFileRoute} from '@tanstack/react-router';
import {useEffect, useRef, useState} from 'react';

import {Button} from '@/components/ui/button';
import {AuthLayout} from '@/features/auth/components/auth-layout';
import {useTurnOffReminderByLink} from '@/features/notifications/api/use-import-reminders';
import {TEXT_LINK} from '@/features/support/constants';
import {HttpError} from '@/utils/api';
import {pageHead} from '@/utils/page-title';

/**
 * The link in an import reminder email, open logged in or out. The code after `#` stays in the browser, out of server
 * logs, and turning the reminder off needs nothing else.
 */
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
    // A second (StrictMode) run would send the code twice.
    if (started.current || !token) return;
    started.current = true;
    mutate(token);
  }, [mutate, token]);

  const linkBroken =
    !token || (turnOff.error instanceof HttpError && [400, 404].includes(turnOff.error.status));
  const settings = (
    <Link to='/settings/notifications' className={TEXT_LINK}>
      Notifications
    </Link>
  );
  const outcome = () => {
    if (linkBroken)
      return <p>This link doesn&apos;t work. Log in and turn the reminder off in {settings}.</p>;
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
