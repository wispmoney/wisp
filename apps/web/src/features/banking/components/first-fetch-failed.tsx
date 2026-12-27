import type {BankConnection} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';
import {use} from 'react';

import {TextLink} from '@/components/core/button';
import {Card} from '@/components/core/card';
import {StateBlock} from '@/components/core/state-block';
import {PageStatus, usePageQuestion} from '@/components/shared/page-status';

import {firstFetchAdvice, firstFetchFailure} from '../utils/first-fetch';

type FailedProps = {connections: readonly BankConnection[]};

const openAccounts = <TextLink to='/accounts'>Open Accounts</TextLink>;

export function FirstFetchFailed({connections}: FailedProps) {
  return (
    <StateBlock
      announced
      icon={<CircleAlert />}
      title={firstFetchFailure(connections)}
      detail={
        firstFetchAdvice(connections, 'in Accounts') ??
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
  return (
    <Card
      aria-label={title}
      icon={<CircleAlert aria-hidden />}
      title={title}
      titleRef={waitingHeading}
      detail={
        <>
          {firstFetchAdvice(connections, isInAccounts ? 'below' : 'in Accounts') ??
            "Wisp tries again on its own. You don't need to do anything."}
          {!isInAccounts && <span className='mt-1 block'>{openAccounts}</span>}
        </>
      }
    />
  );
}
