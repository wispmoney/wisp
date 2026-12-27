import type {BankConnection} from '@wisp/contracts';
import {CircleAlert} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {StateBlock} from '@/components/core/state-block';
import {listed} from '@/utils/listed';

import {isReauthorizationRequired} from '../utils/bank-sync-status';
import {bankNamesOf} from '../utils/first-fetch';

export function FirstFetchFailed({connections}: {connections: readonly BankConnection[]}) {
  const hasEnded = connections.some(isReauthorizationRequired);
  return (
    <StateBlock
      icon={<CircleAlert />}
      title={`Couldn't get transactions from ${listed(bankNamesOf(connections))}`}
      detail={
        hasEnded
          ? 'Access expired. Reconnect the bank in Accounts.'
          : 'Wisp tries again on its own. Accounts shows how each bank is doing.'
      }
      action={<TextLink to='/accounts'>Open Accounts</TextLink>}
    />
  );
}
