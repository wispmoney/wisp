import {useQuery} from '@tanstack/react-query';

import {useBankSync} from '@/hooks/use-current-account';
import type {Failure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {accountFreshness, coveredThroughOf, restsOnCoverage} from '../utils/account-freshness';
import {importedBesideSync} from '../utils/account-groups';
import type {ReportAccount} from '../utils/report-account';
import {dataCoverageQueryOptions} from './data-coverage';
import {useAccountArtwork} from './use-account-artwork';
import {useAccountNames} from './use-account-names';
import {useHeldBankConnections} from './use-held-bank-connections';

export function useReportAccounts(): {accounts?: ReportAccount[]; failure?: Failure} {
  const {bankConnections, failure} = useHeldBankConnections();
  const {data: coverage, isLoading: isCoverageLoading} = useQuery(
    dataCoverageQueryOptions(useLocalDate()),
  );
  const names = useAccountNames();
  const now = useNow();
  const bankSync = useBankSync();
  const shown = (bankConnections ?? []).flatMap((connection) =>
    connection.bankAccounts
      .filter(({isHidden}) => !isHidden)
      .map((account) => ({account, connection})),
  );
  const artwork = useAccountArtwork(shown.map(({account}) => account.id));
  if (failure) return {failure};
  if (!bankConnections) return {};
  return {
    accounts: shown.map(({account, connection}) => ({
      id: account.id,
      name: names.get(account.id)!,
      bankName: account.bankName,
      currency: account.currency,
      artwork: artwork(account.id),
      freshness:
        isCoverageLoading && restsOnCoverage(connection, bankSync)
          ? undefined
          : accountFreshness({
              connection,
              coveredThrough: coveredThroughOf(coverage, account.id),
              now,
              bankSync,
              besideSync: importedBesideSync(account, bankConnections),
            }).label,
    })),
  };
}
