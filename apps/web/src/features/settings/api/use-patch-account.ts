import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';
import {toast} from 'sonner';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api, wasToasted} from '@/utils/api';
import {toastRequest} from '@/utils/toast-request';

const NAME_KEY = ['account', 'name'];
const TIME_ZONE_KEY = ['account', 'time-zone'];

const useAccountMutation = ({
  mutationKey,
  onError,
}: {mutationKey?: string[]; onError?: (error: HttpError) => void} = {}) => {
  const queryClient = useQueryClient();

  return useMutation<Account, HttpError, AccountUpdateRequest>({
    mutationKey,
    mutationFn: async (dto) => {
      return await api.patch<Account>('/accounts/me', dto);
    },
    onSuccess: (updatedAccount) => {
      queryClient.setQueryData(CURRENT_ACCOUNT_KEY, updatedAccount);
    },
    onError,
  });
};

export const NAME_SAVE_FAILED = "Couldn't save your name. Try again.";
export const TIME_ZONE_SAVE_FAILED = "Couldn't save your time zone. Try again.";

/**
 * The save can finish after its form closes, so progress and success toast; the caller reports a failure. Pending
 * counts a save from a form closed while it ran, so one opened again waits for it.
 */
export const usePatchAccount = () => {
  const {mutateAsync} = useAccountMutation({mutationKey: NAME_KEY});
  const isPending = useIsMutating({mutationKey: NAME_KEY}) > 0;

  const patchAccount = (dto: AccountUpdateRequest) => {
    return toastRequest(mutateAsync(dto), {loading: 'Saving name…', success: 'Name saved.'});
  };

  return {patchAccount, isPending};
};

/** The row shows the result; the caller reports a failure. Pending counts a save from a form closed while it ran. */
export const useUpdateTimeZone = () => {
  const {mutateAsync} = useAccountMutation({mutationKey: TIME_ZONE_KEY});
  const isPending = useIsMutating({mutationKey: TIME_ZONE_KEY}) > 0;

  const updateTimeZone = (timeZone: string) => mutateAsync({timeZone});

  return {updateTimeZone, isPending};
};

/** The switch shows the result; a failure toasts, since the switch has no line of its own. */
export const useUpdateAiCategorization = () => {
  const {mutate, isPending} = useAccountMutation({
    onError: (error) => {
      if (!wasToasted(error)) toast.error("Couldn't save the setting. Try again.");
    },
  });

  const updateAiCategorization = (aiCategorizationEnabled: boolean) =>
    mutate({aiCategorizationEnabled});

  return {updateAiCategorization, isPending};
};
