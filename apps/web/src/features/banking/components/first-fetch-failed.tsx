import type {BankConnection} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {use} from 'react';

import {TextLink} from '@/components/core/button';
import {OpenMessage} from '@/components/core/open-message';
import {StateBlock} from '@/components/core/state-block';
import {PageStatus, usePageQuestion} from '@/components/shared/page-status';
import {useBankSync} from '@/hooks/use-current-account';

import {firstFetchAdvice, firstFetchFailure} from '../utils/first-fetch';

type FailedProps = {connections: readonly BankConnection[]};

function OpenAccounts({isFromHome}: {isFromHome?: boolean}) {
  return (
    <TextLink to='/accounts' state={{isFromHome}}>
      Open Accounts
    </TextLink>
  );
}

const NO_BANK_SYNC = "Bank sync isn't available yet.";

function useAdvice(connections: FailedProps['connections'], place: string) {
  if (!useBankSync()) return NO_BANK_SYNC;
  return (
    firstFetchAdvice(connections, place) ??
    "Wisp tries again on its own. You don't need to do anything."
  );
}

export function FirstFetchFailed({connections}: FailedProps) {
  return (
    <StateBlock
      announced
      icon={<CircleAlert />}
      title={firstFetchFailure(connections)}
      detail={useAdvice(connections, 'in Accounts')}
      action={<OpenAccounts />}
    />
  );
}

export function FirstFetchFailedMessage({
  connections,
  page,
}: FailedProps & {page: 'home' | 'trends' | 'accounts'}) {
  const title = firstFetchFailure(connections);
  usePageQuestion(title);
  const {waitingHeading} = use(PageStatus)!;
  const isInAccounts = page === 'accounts';
  const advice = useAdvice(connections, isInAccounts ? 'below' : 'in Accounts');
  return (
    <OpenMessage
      kind='failure'
      aria-label={title}
      title={title}
      titleRef={waitingHeading}
      detail={
        <>
          {advice}
          {!isInAccounts && (
            <span className='mt-1 block'>
              <OpenAccounts isFromHome={page === 'home'} />
            </span>
          )}
        </>
      }
    />
  );
}
