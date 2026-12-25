import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {withData} from '@/features/banking/utils/first-fetch';

import {useAddData} from './use-add-data';

export function useStartData() {
  const {bankConnections, isError, fetchStatus} = useGetAllBankConnections();
  const {awaitsImportAnswer} = useAddData();
  const connections = bankConnections?.filter(isConnectedBank);
  const hasNone = connections !== undefined && withData(connections).length === 0;
  return {
    isEmpty: hasNone && !awaitsImportAnswer,
    mayBeEmpty: hasNone || (!connections && !isError && fetchStatus !== 'paused'),
    isHeld: hasNone && awaitsImportAnswer,
    connections: hasNone ? undefined : connections,
  };
}
