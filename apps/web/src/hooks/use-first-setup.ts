import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

type SetupChange = Pick<AccountUpdateRequest, 'setupDone' | 'statementBankId'>;

export function useSaveSetup() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<Account>([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: (account) => queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account),
  });
  const {mutate} = useMutation({
    ...writes,
    scope: {id: 'first-setup'},
    mutationFn: (change: SetupChange) =>
      api.patch<Account>('/accounts/me', change, {quiet: true, failsInPlace: true}),
    onMutate: async (change) => {
      const before = await writes.onMutate();
      const {setupDone, ...bank} = change;
      queryClient.setQueryData<Account>(
        CURRENT_ACCOUNT_KEY,
        (account) =>
          account && {
            ...account,
            ...bank,
            setupDoneAt: account.setupDoneAt ?? (setupDone ? new Date().toISOString() : null),
          },
      );
      return before;
    },
  });
  return mutate;
}
