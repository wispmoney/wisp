import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  type Account,
  BANK_CONNECTION_ERROR_COPY,
  type BankAccount,
  type BankConnection,
  type SetBankAccountBalanceRequest,
} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {
  readBankConnections,
  storeBankAccount,
} from '@/features/banking/api/use-get-all-bank-connections';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {dayIn} from '@/utils/time-zones';
import {readAfterLostAnswer, unconfirmed} from '@/utils/unconfirmed-write';

import {invalidateAfterImportChange} from './use-bank-imports';

function mayHoldEntry(account: BankAccount | undefined, enteredOn: string) {
  const {balanceSource, balanceSourceDate} = account ?? {};
  if (!balanceSourceDate) return false;
  return balanceSource === 'stated'
    ? balanceSourceDate >= enteredOn
    : balanceSourceDate > enteredOn;
}

export function useSetAccountBalance({failsInPlace = false} = {}) {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    meta: {savesChange: true},
    mutationFn: async ({accountId, amount}: {accountId: string; amount: string}) => {
      const connectionOf = (connections: BankConnection[] | undefined) =>
        connections?.find(({bankAccounts}) => bankAccounts.some(({id}) => id === accountId))?.id;
      const connectionId =
        connectionOf(queryClient.getQueryData(bankQueryKeys.connections)) ??
        connectionOf(await readBankConnections());
      if (!connectionId) throw new AccountGoneError();
      const owner = queryClient.getQueryData<Account | null>(CURRENT_ACCOUNT_KEY);
      const enteredOn = dayIn(owner?.timeZone);
      try {
        return await api.put<BankAccount>(
          `/bank-connections/${connectionId}/accounts/${accountId}/balance`,
          {amount} satisfies SetBankAccountBalanceRequest,
          {failsInPlace},
        );
      } catch (error) {
        const accountIn = (connections: BankConnection[]) =>
          connections.flatMap(({bankAccounts}) => bankAccounts).find(({id}) => id === accountId);
        const holdsEntry = (account: BankAccount | undefined) =>
          account?.balanceSource === 'stated' &&
          mayHoldEntry(account, enteredOn) &&
          Number(account.currentBalanceAmount) === Number(amount);
        const account = accountIn(
          await readAfterLostAnswer(error, readBankConnections, (connections) =>
            holdsEntry(accountIn(connections)),
          ),
        );
        if (!account) throw new AccountGoneError();
        if (holdsEntry(account)) return account;
        throw mayHoldEntry(account, enteredOn)
          ? unconfirmed(error)
          : new Error('The balance was not saved.');
      }
    },
    onSuccess: (account) => {
      storeBankAccount(queryClient, account);
    },
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {setAccountBalance: mutateAsync, isPending};
}

export class AccountGoneError extends Error {
  constructor() {
    super(BANK_CONNECTION_ERROR_COPY.bank_account_not_found.title);
    this.name = 'AccountGoneError';
  }
}
