import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api, wasToasted} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

const CLOSED = {importReminderStep: false} satisfies AccountUpdateRequest;

export function useCloseReminderStep() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<Account>([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: (account) => queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account),
  });
  const show = (importReminderStep: boolean) =>
    queryClient.setQueryData<Account>(
      CURRENT_ACCOUNT_KEY,
      (account) => account && {...account, importReminderStep},
    );
  const {mutate} = useMutation({
    ...writes,
    mutationFn: () => api.patch<Account>('/accounts/me', CLOSED),
    onMutate: async () => {
      const before = await writes.onMutate();
      show(false);
      return before;
    },
    onError: (error, sent, before) => {
      show(true);
      writes.onError(error, sent, before);
      if (!wasToasted(error)) notice.failure("Couldn't close the reminder. Try again.");
    },
  });
  return () => mutate();
}
