import {useQuery} from '@tanstack/react-query';
import {useRef, useState} from 'react';

import {PropertyGroup, PropertyRow, SteadyPropertyRow} from '@/components/core/property-row';
import {ReportingCurrencyRow} from '@/features/reporting-currency/components/reporting-currency-row';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {formatTimeZone} from '@/utils/time-zones';

import {pendingEmailQuery} from '../api/use-pending-email-change';
import {WaitingEmailRow} from './email-change/waiting-email-row';
import {MonthStartRow} from './month-start-row';
import {TimeZoneRow} from './time-zone-row';
import {useOpenSettingsForm} from './use-settings-form';

export function ProfileSettings() {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const openForm = useOpenSettingsForm();
  const pendingEmail = useQuery(pendingEmailQuery);
  const rows = useRef<HTMLDivElement>(null);
  const [cancelled, setCancelled] = useState(false);

  if (!currentAccount) return null;

  const waiting = pendingEmail.data?.email === currentAccount.email ? null : pendingEmail.data;
  const isFirstCheck = !pendingEmail.isFetched && pendingEmail.isFetching;
  return (
    <div ref={rows}>
      <PropertyGroup>
        <PropertyRow
          label='Name'
          value={currentAccount.name || 'Not set'}
          onClick={({currentTarget}) => openForm({form: 'change-name'}, currentTarget)}
        />
        <PropertyRow
          data-setting='email'
          label='Email'
          value={currentAccount.email}
          onClick={({currentTarget}) => {
            setCancelled(false);
            openForm({form: 'change-email'}, currentTarget);
          }}
        />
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
            <SteadyPropertyRow
              loading
              label='Time zone'
              longest={formatTimeZone(currentAccount.timeZone)}
            />
            <SteadyPropertyRow label='Main currency' loading />
            <SteadyPropertyRow label='Month start' loading />
          </>
        ) : (
          <>
            <TimeZoneRow timeZone={currentAccount.timeZone} />
            <ReportingCurrencyRow />
            <MonthStartRow saved={currentAccount.monthStartDay} />
          </>
        )}
      </PropertyGroup>
      <p role='status' className='sr-only font-text'>
        {cancelled && 'Email change cancelled.'}
      </p>
    </div>
  );
}
