import type {BankConnection} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {Card} from '@/components/core/card';
import {StateBlock} from '@/components/core/state-block';
import {usePageQuestion} from '@/components/shared/page-status';

import {isReauthorizationRequired} from '../utils/bank-sync-status';
import {firstFetchFailure} from '../utils/first-fetch';

type FailedProps = {connections: readonly BankConnection[]};

const hasEnded = (connections: FailedProps['connections']) =>
  connections.some(isReauthorizationRequired);

const openAccounts = <TextLink to='/accounts'>Open Accounts</TextLink>;

export function FirstFetchFailed({connections}: FailedProps) {
  return (
    <StateBlock
      announced
      icon={<CircleAlert />}
      title={firstFetchFailure(connections)}
      detail={
        hasEnded(connections)
          ? 'Access expired. Reconnect the bank in Accounts.'
          : 'Wisp tries again on its own. Accounts shows how each bank is doing.'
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
  const place = isInAccounts ? 'below' : 'in Accounts';
  return (
    <Card
      aria-label={title}
      icon={<CircleAlert aria-hidden />}
      title={title}
      detail={
        <>
          {hasEnded(connections)
            ? `Access expired. Reconnect the bank ${place}.`
            : "Wisp tries again on its own. You don't need to do anything."}
          {!isInAccounts && <span className='mt-1 block'>{openAccounts}</span>}
        </>
      }
    />
  );
}
