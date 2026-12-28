import type {AccountUpdateRequest} from '@wisp/contracts';
import {createContext, use} from 'react';

import {notice} from '@/components/core/notice';
import {useSaveAccount} from '@/hooks/use-save-account';
import {isReportedElsewhere, reportedAsOfflineOrRateLimit} from '@/utils/api';

type SetupChange = Pick<AccountUpdateRequest, 'setupDone' | 'statementBankId'>;

const NOT_SAVED = {
  skip: "Couldn't save that you skipped setup. You may see it again.",
  bank: "Couldn't save your bank. Go back to choose it again.",
};

export const useSaveSetup = () =>
  useSaveAccount<SetupChange>({
    scope: {id: 'first-setup'},
    savesChange: false,
    failsInPlace: true,
    onError: (error, sent) => {
      if (!isReportedElsewhere(error) && !reportedAsOfflineOrRateLimit(error))
        notice.failure(sent.setupDone ? NOT_SAVED.skip : NOT_SAVED.bank);
    },
  });

export const SetupVisit = createContext(false);
export const useIsSetupVisit = () => use(SetupVisit);
