import {useQuery} from '@tanstack/react-query';
import {format, parseISO} from 'date-fns';
import {useRef, useState} from 'react';

import {PropertyGroup, PropertyRow, SteadyPropertyRow} from '@/components/core/property-row';
import {EmailAddress} from '@/components/shared/email-address';
import {useCurrentAccount, useTwoFactorEnabled} from '@/hooks/use-current-account';

import {pendingEmailQuery} from '../api/use-pending-email-change';
import {WaitingEmailRow} from './email-change/waiting-email-row';
import {SessionList} from './session/session-list';
import {useOpenSettingsForm} from './use-settings-form';

const TWO_FACTOR = 'Two-factor authentication';

export function LoginSettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const twoFactorEnabled = useTwoFactorEnabled();
  const openForm = useOpenSettingsForm();
  const pendingEmail = useQuery(pendingEmailQuery);
  const rows = useRef<HTMLDivElement>(null);
  const [cancelled, setCancelled] = useState(false);

  if (!currentAccount) return null;

  const {email, passwordChangedAt} = currentAccount;
  const waiting = pendingEmail.data?.email === email ? null : pendingEmail.data;
  const isFirstCheck = !pendingEmail.isFetched && pendingEmail.isFetching;
  const passwordState = passwordChangedAt ? (
    `Last changed ${format(parseISO(passwordChangedAt), 'd MMM yyyy')}`
  ) : (
    <span aria-hidden>••••••••</span>
  );
  return (
    <div className='flex flex-col gap-8'>
      <div ref={rows}>
        <PropertyGroup>
          {email && (
            <PropertyRow
              data-setting='email'
              label='Email'
              value={<EmailAddress>{email}</EmailAddress>}
              onClick={({currentTarget}) => {
                setCancelled(false);
                openForm({form: 'change-email'}, currentTarget);
              }}
            />
          )}
          {waiting && (
            <WaitingEmailRow
              waiting={waiting}
              onCancelled={() => {
                setCancelled(true);
                rows.current?.querySelector<HTMLElement>('[data-setting="email"]')?.focus();
              }}
            />
          )}
          {isFirstCheck ? (
            <>
              <SteadyPropertyRow loading label='Password' longest={passwordState} />
              <SteadyPropertyRow loading label={TWO_FACTOR} longest='Off' />
            </>
          ) : (
            <>
              <PropertyRow
                data-setting='password'
                label='Password'
                value={passwordState}
                onClick={({currentTarget}) => openForm({form: 'change-password'}, currentTarget)}
              />
              <PropertyRow
                data-setting='two-factor'
                label={TWO_FACTOR}
                value={twoFactorEnabled ? 'On' : 'Off'}
                onClick={({currentTarget}) =>
                  openForm(
                    {form: twoFactorEnabled ? 'two-factor-off' : 'two-factor'},
                    currentTarget,
                  )
                }
              />
            </>
          )}
        </PropertyGroup>
        <p role='status' className='sr-only font-text'>
          {cancelled && 'Email change cancelled.'}
        </p>
      </div>
      <SessionList />
    </div>
  );
}
