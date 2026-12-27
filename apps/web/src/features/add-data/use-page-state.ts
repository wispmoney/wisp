import type {ReportingCurrency} from '@wisp/contracts';

import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {pageStateOf} from '@/features/banking/utils/page-state';
import {useIsOnline} from '@/hooks/use-connection';
import {DEVICE_OFFLINE, useHeldFailure} from '@/hooks/use-held-failure';

import {useAddData} from './use-add-data';

type CurrencyAnswer = {settings: ReportingCurrency | undefined; isCurrencyKnown: boolean};

export function usePageState({
  hasData,
  ...currency
}: CurrencyAnswer & {hasData: boolean | undefined}) {
  const {bankConnections, ...read} = useGetAllBankConnections();
  const banksFailure = useHeldFailure({...read, data: bankConnections});
  const isOnline = useIsOnline();
  const {awaitsImportAnswer} = useAddData();
  return pageStateOf({
    ...currency,
    hasData,
    awaitsImportAnswer,
    banks: bankConnections?.filter(isConnectedBank),
    banksFailure,
    deviceOffline: isOnline ? undefined : {error: DEVICE_OFFLINE, retry: read.refetch},
  });
}
