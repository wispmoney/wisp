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
import {sendOrFind} from '@/utils/unconfirmed-write';

import {holdsStatedBalance} from '../utils/stated-balance';
import {invalidateAfterImportChange} from './use-bank-imports';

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
      return sendOrFind(
        queryClient,
        () =>
          api.put<BankAccount>(
            `/bank-connections/${connectionId}/accounts/${accountId}/balance`,
            {amount} satisfies SetBankAccountBalanceRequest,
            {failsInPlace},
          ),
        async () =>
          (await readBankConnections())
            .flatMap(({bankAccounts}) => bankAccounts)
            .find(
              (account) =>
                account.id === accountId && holdsStatedBalance(account, {amount, enteredOn}),
            ),
      );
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
