import {useQuery} from '@tanstack/react-query';

import {useBankSync} from '@/hooks/use-current-account';
import type {Failure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {accountCoverage, accountFreshness, restsOnCoverage} from '../utils/account-freshness';
import {importedBesideSync} from '../utils/account-groups';
import type {ReportAccount} from '../utils/report-account';
import {dataCoverageQueryOptions} from './data-coverage';
import {useAccountArtwork} from './use-account-artwork';
import {useAccountNames} from './use-account-names';
import {useHeldBankConnections} from './use-held-bank-connections';

export function useReportAccounts(): {accounts?: ReportAccount[]; failure?: Failure} {
  const {bankConnections, failure} = useHeldBankConnections();
  const coverage = useQuery(dataCoverageQueryOptions(useLocalDate()));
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
  const freshnessOf = ({account, connection}: (typeof shown)[number]) => {
    const {coveredThrough, knowledge} = accountCoverage(coverage, account);
    if (knowledge === 'awaited' && restsOnCoverage(connection, bankSync)) return undefined;
    const besideSync = importedBesideSync(account, bankConnections);
    const freshness = accountFreshness({connection, coveredThrough, now, bankSync, besideSync});
    return freshness?.label ?? null;
  };
  return {
    accounts: shown.map(({account, connection}) => ({
      id: account.id,
      name: names.get(account.id)!,
      bankName: account.bankName,
      currency: account.currency,
      artwork: artwork(account.id),
      freshness: freshnessOf({account, connection}),
    })),
  };
}
