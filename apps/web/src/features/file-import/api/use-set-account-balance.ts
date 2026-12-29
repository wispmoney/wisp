import {useMutation, useQueryClient} from '@tanstack/react-query';
import {
  BANK_CONNECTION_ERROR_COPY,
  type BankAccount,
  type BankConnection,
  type SetBankAccountBalanceRequest,
} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {readBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {api} from '@/utils/api';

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
      return api.put<BankAccount>(
        `/bank-connections/${connectionId}/accounts/${accountId}/balance`,
        {amount} satisfies SetBankAccountBalanceRequest,
        {failsInPlace},
      );
    },
    onSuccess: (account) => {
      queryClient.setQueryData<BankConnection[]>(bankQueryKeys.connections, (connections) =>
        connections?.map((connection) => ({
          ...connection,
          bankAccounts: connection.bankAccounts.map((existing) =>
            existing.id === account.id ? account : existing,
          ),
        })),
      );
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
