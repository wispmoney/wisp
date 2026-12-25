import {useQuery} from '@tanstack/react-query';

import {useBankSync} from '@/hooks/use-current-account';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';
import {savedDataStatus} from '@/utils/query-status';

import {accountFreshness, coveredThroughOf} from '../utils/account-freshness';
import {importedBesideSync} from '../utils/account-groups';
import type {ReportAccount} from '../utils/report-account';
import {dataCoverageQueryOptions} from './data-coverage';
import {useAccountNames} from './use-account-names';
import {useBankArtwork} from './use-bank-artwork';
import {useGetAllBankConnections} from './use-get-all-bank-connections';

export function useReportAccounts(): {accounts?: ReportAccount[]; failure?: Failure} {
  const {bankConnections, ...query} = useGetAllBankConnections();
  const status = savedDataStatus({...query, data: bankConnections});
  const failure = useHeldFailure({
    ...query,
    isError: status.isError,
    data: status.isError ? undefined : bankConnections,
  });
  const {data: coverage} = useQuery(dataCoverageQueryOptions(useLocalDate()));
  const names = useAccountNames();
  const now = useNow();
  const bankSync = useBankSync();
  const shown = (bankConnections ?? []).flatMap((connection) =>
    connection.bankAccounts
      .filter(({isHidden}) => !isHidden)
      .map((account) => ({account, connection})),
  );
  const artwork = useBankArtwork(shown.map(({account}) => account.bankName));
  if (failure) return {failure};
  if (!bankConnections) return {};
  return {
    accounts: shown.map(({account, connection}) => ({
      id: account.id,
      name: names.get(account.id)!,
      bankName: account.bankName,
      artwork: artwork(account.bankName, connection),
      freshness: accountFreshness({
        connection,
        coveredThrough: coveredThroughOf(coverage, account.id),
        now,
        bankSync,
        besideSync: importedBesideSync(account, bankConnections),
      }).label,
    })),
  };
}
