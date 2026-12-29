import {useQueryClient} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {useSaveAccount} from '@/hooks/use-save-account';
import {wasToasted} from '@/utils/api';

export function useCloseReminderStep() {
  const queryClient = useQueryClient();
  const show = (importReminderStep: boolean) =>
    queryClient.setQueryData<Account>(
      CURRENT_ACCOUNT_KEY,
      (account) => account && {...account, importReminderStep},
    );
  const {mutate} = useSaveAccount({
    onSend: () => show(false),
    onError: (error) => {
      show(true);
      if (!wasToasted(error)) notice.failure("Couldn't close the reminder. Try again.");
    },
  });
  return (onFailed: () => void) => mutate({importReminderStep: false}, {onError: onFailed});
}
