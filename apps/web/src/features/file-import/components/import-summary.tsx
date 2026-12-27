import type {BankImportSummary} from '@wisp/contracts';
import {CopyCheck} from 'lucide-react';
import {useState} from 'react';

import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';

import {possibleDuplicates} from '../utils/import-format';
import {BalanceQuestion} from './balance-question';
import {DecidedMatches, type Matches} from './decided-matches';
import {ImportAccounts} from './import-accounts';
import {ImportReminder} from './import-reminder';
import {NeverSentRows} from './never-sent-rows';
import {StatementGaps} from './statement-gaps';
import {useKnownAccounts} from './use-known-accounts';

const SECTION = 'py-3.5 first:pt-0';

export function ImportSummaryBody({
  summary,
  matches,
  onReview,
  onImport,
}: {
  summary: BankImportSummary;
  matches: Matches;
  onReview: () => void;
  onImport: () => void;
}) {
  const known = useKnownAccounts();
  const [asksBalance] = useState(summary.accountsWithoutBalance.length > 0);
  const [neverSentAdded, setNeverSentAdded] = useState<ReadonlySet<string>>(new Set());
  const neverSent = {
    added: neverSentAdded,
    onAdded: (ids: readonly string[]) =>
      setNeverSentAdded((current) => new Set([...current, ...ids])),
  };
  const fileAccounts = summary.accounts.filter(
    ({id, created}) => created || known.get(id)?.synced === false,
  );

  return (
    <div data-testid='bank-import-summary'>
      <div className='divide-y divide-rule'>
        {summary.rowsDoubtful > 0 && (
          <div>
            <Row
              look='way'
              leading={<Mark size='way' tone='var(--color-action)' icon={<CopyCheck />} />}
              title={possibleDuplicates(summary.rowsDoubtful)}
              detail='They may already be in Wisp'
              onClick={onReview}
            />
          </div>
        )}
        {asksBalance && (
          <div className={SECTION}>
            <BalanceQuestion summary={summary} known={known} />
          </div>
        )}
        {summary.statementGaps.length > 0 && (
          <div className={SECTION}>
            <StatementGaps summary={summary} known={known} onImport={onImport} />
          </div>
        )}
        {fileAccounts.length > 0 && <ImportReminder accountIds={fileAccounts.map(({id}) => id)} />}
        {summary.accounts.length > 0 && (
          <ImportAccounts accounts={summary.accounts} known={known} />
        )}
      </div>
      <NeverSentRows summary={summary} kind='not_in_bank' {...neverSent} />
      <NeverSentRows summary={summary} kind='removed_by_sync' {...neverSent} />
      <DecidedMatches {...matches} />
    </div>
  );
}
