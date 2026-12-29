import type {BankAccount} from '@wisp/contracts';
import {useState} from 'react';

import {useSetAccountBalance} from '@/features/file-import/api/use-set-account-balance';
import {
  BALANCE_SAVE_FAILED,
  type BalanceFailure,
  WRONG_BALANCE,
  balanceFailure,
  parseBalanceAmount,
} from '@/features/file-import/utils/balance-copy';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {HIDDEN_DIGITS, areAmountsHidden} from '@/utils/hidden-amounts';

function toTwoDecimals(amount: string) {
  const [whole, fraction = ''] = amount.split('.');
  return `${whole}.${fraction.padEnd(2, '0').slice(0, 2)}`;
}

export function useBalanceEdit(account: BankAccount, onDone: () => void) {
  const {currentBalanceAmount} = account;
  const [saved] = useState(
    currentBalanceAmount === null ? '' : toTwoDecimals(currentBalanceAmount),
  );
  const [draft, setDraft] = useState(saved);
  const [isEdited, setIsEdited] = useState(false);
  const [kind, setKind] = useState<BalanceFailure['kind']>();
  const failure = useFailureInPlace(BALANCE_SAVE_FAILED);
  const {setAccountBalance, isPending} = useSetAccountBalance({failsInPlace: true});

  const isChanged = isEdited && draft.trim() !== '';
  const isMasked = saved !== '' && !isEdited && areAmountsHidden();

  const save = async () => {
    if (isPending || !isChanged) return;
    const amount = parseBalanceAmount(draft);
    if (amount === null) {
      failure.giveWay();
      return setKind('wrong');
    }
    setKind(undefined);
    const report = failure.attempt();
    try {
      await setAccountBalance({accountId: account.id, amount});
      onDone();
    } catch (error) {
      const {kind, ...words} = balanceFailure(error);
      setKind(kind);
      report(error, words);
    }
  };
  const edit = (next: string) => {
    setDraft(next);
    setIsEdited(true);
    setKind(undefined);
    failure.giveWay();
  };
  return {
    field: isMasked ? {value: '', placeholder: HIDDEN_DIGITS} : {value: draft},
    edit,
    save,
    isChanged,
    isPending,
    isWrong: kind === 'wrong',
    failed: failure.failed,
    failure: {
      text: kind === 'wrong' ? WRONG_BALANCE : failure.inPlace.text,
      room: [WRONG_BALANCE, ...failure.inPlace.room] as const,
    },
  };
}
