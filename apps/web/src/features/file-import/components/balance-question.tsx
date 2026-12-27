import type {BankImportSummary} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {AmountField} from '@/components/core/field';
import {useFailureReport} from '@/hooks/use-failure-report';
import {saveFailureTexts} from '@/utils/save-failure';

import {useSetAccountBalance} from '../api/use-set-account-balance';
import {
  BALANCE_HELP,
  BALANCE_SAVE_FAILED,
  type BalanceFailure,
  WRONG_BALANCE,
  balanceFailure,
  balanceLabel,
  parseBalanceAmount,
} from '../utils/balance-copy';
import {type KnownAccount, importAccountName} from './use-known-accounts';

const ROOM = saveFailureTexts(BALANCE_SAVE_FAILED);

export function BalanceQuestion({
  summary,
  known,
}: {
  summary: BankImportSummary;
  known: Map<string, KnownAccount>;
}) {
  const [asked] = useState(() => {
    const order = summary.accounts.map(({id}) => id);
    const [account] = [...summary.accountsWithoutBalance].sort(
      (left, right) => order.indexOf(left.id) - order.indexOf(right.id),
    );
    return account && {account, areMore: summary.accountsWithoutBalance.length > 1};
  });
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState<string>();
  const [kind, setKind] = useState<BalanceFailure['kind']>();
  const failure = useFailureReport(BALANCE_SAVE_FAILED);
  const {trackShown} = failure;
  useEffect(() => trackShown(true), [trackShown]);
  const {setAccountBalance, isPending} = useSetAccountBalance({failsInPlace: true});
  if (!asked) return null;
  const {account, areMore} = asked;
  const isSaved = saved !== undefined && saved === value;

  const save = async () => {
    const amount = parseBalanceAmount(value);
    if (amount === null) {
      failure.giveWay();
      return setKind('wrong');
    }
    setKind(undefined);
    const report = failure.attempt();
    try {
      await setAccountBalance({accountId: account.id, amount});
      setSaved(value);
    } catch (error) {
      const {kind, ...words} = balanceFailure(error);
      setKind(kind);
      report(error, words);
    }
  };

  return (
    <form
      noValidate
      aria-label='Balance today'
      onSubmit={(event) => {
        event.preventDefault();
        if (!isPending && !isSaved) void save();
      }}
    >
      <AmountField
        label={
          summary.accounts.length > 1
            ? balanceLabel(importAccountName(account, known))
            : "What's your balance today?"
        }
        currency={account.currency}
        value={value}
        busy={isPending}
        refused={kind === 'wrong'}
        hint={BALANCE_HELP}
        failure={{
          text: kind === 'wrong' ? WRONG_BALANCE : failure.inPlace.text,
          room: [WRONG_BALANCE, ...ROOM],
        }}
        onChange={(event) => {
          setValue(event.target.value);
          setKind(undefined);
          failure.giveWay();
        }}
        action={
          <Button
            type='submit'
            variant='field'
            disabled={!value.trim()}
            locked={isSaved}
            busy={isPending}
            busyLabel='Saving…'
            failed={kind === 'failed'}
          >
            {isSaved ? 'Saved' : 'Save'}
          </Button>
        }
      />
      <span role='status' className='sr-only'>
        {isSaved && 'Saved'}
      </span>
      {areMore && (
        <p className='pt-2 text-detail text-ink-quiet'>Add the other balances from Accounts.</p>
      )}
    </form>
  );
}
