import {useHeldFailure} from '@/hooks/use-held-failure';
import {savedDataStatus} from '@/utils/query-status';

import {useGetAllBankConnections} from './use-get-all-bank-connections';

export function useHeldBankConnections() {
  const {bankConnections, ...query} = useGetAllBankConnections();
  const {isError, isPending} = savedDataStatus({...query, data: bankConnections});
  const failure = useHeldFailure(
    {...query, isError, data: bankConnections},
    {countsFailedRefresh: true},
  );
  return {bankConnections, failure, isPending: isPending && !failure};
}
