import type {BankConnection} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {use} from 'react';

import {TextLink} from '@/components/core/button';
import {PageMessage} from '@/components/core/page-message';
import {StateBlock} from '@/components/core/state-block';
import {PageStatus, usePageQuestion} from '@/components/shared/page-status';
import {useBankSync} from '@/hooks/use-current-account';

import {firstFetchAdvice, firstFetchFailure} from '../utils/first-fetch';

type FailedProps = {connections: readonly BankConnection[]};

const openAccounts = <TextLink to='/accounts'>Open Accounts</TextLink>;

const NO_BANK_SYNC = "Bank sync isn't available yet.";

function useAdvice(connections: FailedProps['connections'], place: string) {
  return useBankSync() ? firstFetchAdvice(connections, place) : NO_BANK_SYNC;
}

export function FirstFetchFailed({connections}: FailedProps) {
  return (
    <StateBlock
      announced
      icon={<CircleAlert />}
      title={firstFetchFailure(connections)}
      detail={
        useAdvice(connections, 'in Accounts') ??
        'Wisp tries again on its own. Accounts shows how each bank is doing.'
      }
      action={openAccounts}
    />
  );
}

export function FirstFetchFailedCard({
  connections,
  isInAccounts = false,
}: FailedProps & {isInAccounts?: boolean}) {
  const title = firstFetchFailure(connections);
  usePageQuestion(title);
  const {waitingHeading} = use(PageStatus)!;
  const advice = useAdvice(connections, isInAccounts ? 'below' : 'in Accounts');
  return (
    <PageMessage
      kind='failure'
      aria-label={title}
      icon={<CircleAlert aria-hidden />}
      title={title}
      titleRef={waitingHeading}
      detail={
        <>
          {advice ?? "Wisp tries again on its own. You don't need to do anything."}
          {!isInAccounts && <span className='mt-1 block'>{openAccounts}</span>}
        </>
      }
    />
  );
}
