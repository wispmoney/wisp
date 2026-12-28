import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';
import {createContext, use} from 'react';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api, isReportedElsewhere, reportedAsOfflineOrRateLimit} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

type SetupChange = Pick<AccountUpdateRequest, 'setupDone' | 'statementBankId'>;

const NOT_SAVED = {
  skip: "Couldn't save that you skipped setup. You may see it again.",
  bank: "Couldn't save your bank. Go back to choose it again.",
};

export function useSaveSetup() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<Account>([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: (account) => queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account),
  });
  return useMutation({
    ...writes,
    scope: {id: 'first-setup'},
    mutationFn: (change: SetupChange) =>
      api.patch<Account>('/accounts/me', change, {failsInPlace: true}),
    onError: (error, sent, before) => {
      writes.onError(error, sent, before);
      if (!isReportedElsewhere(error) && !reportedAsOfflineOrRateLimit(error))
        notice.failure(sent.setupDone ? NOT_SAVED.skip : NOT_SAVED.bank);
    },
  });
}

export const SetupVisit = createContext(false);
export const useIsSetupVisit = () => use(SetupVisit);
