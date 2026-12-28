import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {isConnectedBank} from '@/features/banking/utils/bank-sync-status';
import {hasNoData} from '@/features/banking/utils/first-fetch';
import {useHeldFailure} from '@/hooks/use-held-failure';

export function useStartData() {
  const {bankConnections, ...read} = useGetAllBankConnections();
  const failure = useHeldFailure({...read, data: bankConnections});
  const connections = bankConnections?.filter(isConnectedBank);
  const hasNone = connections !== undefined && hasNoData(connections);
  return {
    mayBeEmpty: hasNone || (!connections && !failure),
    connections: hasNone ? undefined : connections,
  };
}
