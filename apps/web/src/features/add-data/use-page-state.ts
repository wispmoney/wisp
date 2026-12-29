import type {ReportingCurrency} from '@wisp/contracts';

import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {hasOnlyHiddenAccounts} from '@/features/banking/utils/first-fetch';
import {type PageFacts, pageStateOf} from '@/features/banking/utils/page-state';
import {useIsOnline} from '@/hooks/use-connection';
import {DEVICE_OFFLINE, WISP_UNREACHABLE, useHeldFailure} from '@/hooks/use-held-failure';

import {useAddData} from './use-add-data';

type CurrencyAnswer = {settings: ReportingCurrency | undefined; isCurrencyKnown: boolean};

export function usePageState({
  hasData,
  ...currency
}: CurrencyAnswer & {hasData: PageFacts['hasData']}) {
  const {bankConnections, ...read} = useGetAllBankConnections();
  const banksFailure = useHeldFailure({...read, data: bankConnections});
  const isOnline = useIsOnline();
  const {awaitsImportAnswer} = useAddData();
  return pageStateOf({
    ...currency,
    hasData,
    awaitsImportAnswer,
    banks: bankConnections?.filter(isConnectedBank),
    areAllHidden: bankConnections !== undefined && hasOnlyHiddenAccounts(bankConnections),
    banksFailure,
    offline: isOnline
      ? undefined
      : {error: navigator.onLine ? WISP_UNREACHABLE : DEVICE_OFFLINE, retry: read.refetch},
  });
}
