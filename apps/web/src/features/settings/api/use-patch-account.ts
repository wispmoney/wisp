import {useIsMutating} from '@tanstack/react-query';
import type {AccountUpdateRequest} from '@wisp/contracts';

import {useSaveAccount} from '@/hooks/use-save-account';
import {toastRequest} from '@/utils/toast-request';

const NAME_KEY = ['account', 'name'];
const TIME_ZONE_KEY = ['account', 'time-zone'];
const MONTH_START_KEY = ['account', 'month-start'];

export const NAME_SAVE_FAILED = "Couldn't save your name. Try again.";
export const MONTH_START_SAVE_FAILED = "Couldn't save when your months start. Try again.";
export const SETTING_SAVE_FAILED = "Couldn't save the setting. Try again.";
export const TIME_ZONE_SAVE_FAILED = "Couldn't save your time zone. Try again.";

export const usePatchAccount = () => {
  const {mutateAsync} = useSaveAccount({mutationKey: NAME_KEY, failsInPlace: true});
  const isPending = useIsMutating({mutationKey: NAME_KEY}) > 0;

  const patchAccount = (dto: AccountUpdateRequest) => {
    return toastRequest(mutateAsync(dto), {loading: 'Saving name…', success: 'Name saved.'});
  };

  return {patchAccount, isPending};
};

export const useUpdateTimeZone = () => {
  const {mutateAsync} = useSaveAccount({mutationKey: TIME_ZONE_KEY});
  const isPending = useIsMutating({mutationKey: TIME_ZONE_KEY}) > 0;

  const updateTimeZone = (timeZone: string) => mutateAsync({timeZone});

  return {updateTimeZone, isPending};
};

export const useUpdateMonthStart = () => {
  const {mutateAsync} = useSaveAccount({
    mutationKey: MONTH_START_KEY,
    failsInPlace: true,
  });
  const isPending = useIsMutating({mutationKey: MONTH_START_KEY}) > 0;

  const updateMonthStart = (monthStartDay: number) => mutateAsync({monthStartDay});

  return {updateMonthStart, isPending};
};

export const useUpdateAiCategorization = () => {
  const {mutateAsync, isPending} = useSaveAccount({failsInPlace: true});

  const updateAiCategorization = (aiCategorizationEnabled: boolean) =>
    mutateAsync({aiCategorizationEnabled});

  return {updateAiCategorization, isPending};
};
