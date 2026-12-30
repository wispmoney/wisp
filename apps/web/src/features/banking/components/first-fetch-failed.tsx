import type {BankConnection} from '@wisp/contracts';
import {use} from 'react';

import {OpenMessage} from '@/components/core/open-message';
import {PageStatus, usePageQuestion} from '@/components/shared/page-status';
import {useBankSync} from '@/hooks/use-current-account';

import {firstFetchAdvice, firstFetchFailure} from '../utils/first-fetch';
import {type MessagePage, OpenAccounts} from './open-accounts';

const NO_BANK_SYNC = "Bank sync isn't available yet.";

function useAdvice(connections: readonly BankConnection[], now: number) {
  if (!useBankSync()) return NO_BANK_SYNC;
  return firstFetchAdvice(connections, now) ?? 'Wisp tries again on its own.';
}

export function SaysFirstFetchFailed({connections}: {connections: readonly BankConnection[]}) {
  usePageQuestion(firstFetchFailure(connections));
  return null;
}

export function FirstFetchFailedMessage({
  connections,
  now,
  page,
}: {
  connections: readonly BankConnection[];
  now: number;
  page: MessagePage;
}) {
  const title = firstFetchFailure(connections);
  usePageQuestion(title);
  const {waitingHeading} = use(PageStatus)!;
  const advice = useAdvice(connections, now);
  return (
    <OpenMessage
      kind='failure'
      aria-label={title}
      title={title}
      titleRef={waitingHeading}
      detail={advice}
      action={page !== 'accounts' && <OpenAccounts />}
    />
  );
}
