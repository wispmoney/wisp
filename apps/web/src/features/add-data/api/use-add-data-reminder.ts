import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

const PATH = '/accounts/me/add-data-reminder';

export function useAddDataReminder() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<Account>([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: (account) => queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account),
  });
  return useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: (wanted: boolean) =>
      wanted
        ? api.put<Account>(PATH, undefined, {failsInPlace: true})
        : api.delete<Account>(PATH, undefined, {failsInPlace: true}),
  });
}
