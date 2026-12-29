import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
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
import {api} from '@/utils/api';
import {readAfterLostAnswer} from '@/utils/unconfirmed-write';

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
      try {
        return await api.put<BankAccount>(
          `/bank-connections/${connectionId}/accounts/${accountId}/balance`,
          {amount} satisfies SetBankAccountBalanceRequest,
          {failsInPlace},
        );
      } catch (error) {
        const connections = await readAfterLostAnswer(error, readBankConnections);
        const account = connections
          .flatMap(({bankAccounts}) => bankAccounts)
          .find(({id}) => id === accountId);
        if (!account) throw new AccountGoneError();
        if (Number(account.currentBalanceAmount ?? NaN) !== Number(amount))
          throw new Error('The balance was not saved.');
        return account;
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
