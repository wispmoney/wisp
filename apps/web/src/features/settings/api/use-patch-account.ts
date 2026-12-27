import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {
  BANK_DERIVED_DATA,
  invalidateBankDerivedData,
} from '@/features/banking/api/invalidate-bank-derived-data';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api, wasToasted} from '@/utils/api';
import {toastRequest} from '@/utils/toast-request';
import {useWritesTo} from '@/utils/unconfirmed-write';

const NAME_KEY = ['account', 'name'];
const TIME_ZONE_KEY = ['account', 'time-zone'];
const MONTH_START_KEY = ['account', 'month-start'];

const useAccountMutation = ({
  mutationKey,
  failsInPlace,
  movesMonths = false,
  onError,
}: {
  mutationKey?: string[];
  failsInPlace?: boolean;
  movesMonths?: boolean;
  onError?: (error: HttpError) => void;
} = {}) => {
  const queryClient = useQueryClient();
  const account = {queryKey: CURRENT_ACCOUNT_KEY};
  const writes = useWritesTo<Account>(movesMonths ? [account, BANK_DERIVED_DATA] : [account], {
    stores: (updatedAccount) => {
      queryClient.setQueryData(CURRENT_ACCOUNT_KEY, updatedAccount);
      if (movesMonths) void invalidateBankDerivedData(queryClient);
    },
  });

  return useMutation({
    ...writes,
    mutationKey,
    meta: {savesChange: true},
    mutationFn: async (dto: AccountUpdateRequest) => {
      return await api.patch<Account>('/accounts/me', dto, {failsInPlace});
    },
    onError: (error: HttpError, sent, before) => {
      writes.onError(error, sent, before);
      onError?.(error);
    },
  });
};

export const NAME_SAVE_FAILED = "Couldn't save your name. Try again.";
export const MONTH_START_SAVE_FAILED = "Couldn't save when your months start. Try again.";
export const TIME_ZONE_SAVE_FAILED = "Couldn't save your time zone. Try again.";

export const usePatchAccount = () => {
  const {mutateAsync} = useAccountMutation({mutationKey: NAME_KEY, failsInPlace: true});
  const isPending = useIsMutating({mutationKey: NAME_KEY}) > 0;

  const patchAccount = (dto: AccountUpdateRequest) => {
    return toastRequest(mutateAsync(dto), {loading: 'Saving name…', success: 'Name saved.'});
  };

  return {patchAccount, isPending};
};

export const useUpdateTimeZone = () => {
  const {mutateAsync} = useAccountMutation({mutationKey: TIME_ZONE_KEY});
  const isPending = useIsMutating({mutationKey: TIME_ZONE_KEY}) > 0;

  const updateTimeZone = (timeZone: string) => mutateAsync({timeZone});

  return {updateTimeZone, isPending};
};

export const useUpdateMonthStart = () => {
  const {mutateAsync} = useAccountMutation({
    mutationKey: MONTH_START_KEY,
    failsInPlace: true,
    movesMonths: true,
  });
  const isPending = useIsMutating({mutationKey: MONTH_START_KEY}) > 0;

  const updateMonthStart = (monthStartDay: number) => mutateAsync({monthStartDay});

  return {updateMonthStart, isPending};
};

export const useUpdateAiCategorization = () => {
  const {mutate, isPending} = useAccountMutation({
    onError: (error) => {
      if (!wasToasted(error)) notice.failure("Couldn't save the setting. Try again.");
    },
  });

  const updateAiCategorization = (aiCategorizationEnabled: boolean) =>
    mutate({aiCategorizationEnabled});

  return {updateAiCategorization, isPending};
};
