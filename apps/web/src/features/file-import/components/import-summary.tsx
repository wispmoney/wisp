import type {BankImportSummary} from '@wisp/contracts';
import {CopyCheck} from 'lucide-react';
import {useState} from 'react';

import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';

import {useBankImportNeverSentRows} from '../api/use-bank-import-never-sent-rows';
import {balanceToAsk} from '../utils/balance-copy';
import {IMPORTED_ROWS_TITLE, possibleDuplicates} from '../utils/import-format';
import {BalanceQuestion} from './balance-question';
import {DecidedMatches} from './decided-matches';
import {ImportAccounts} from './import-accounts';
import {MonthlyReminder} from './import-reminder';
import {NeverSentRows} from './never-sent-rows';
import {RowsWay} from './rows-page';
import {StatementGaps} from './statement-gaps';
import type {SummaryReads} from './use-summary-reads';

export function ImportSummaryBody({
  summary,
  known,
  matches,
  reminders,
  reminderAccountIds,
  hasReminder,
  keepsRoom,
  leftList,
  onRows,
  onReview,
  onImport,
}: {
  summary: BankImportSummary;
  leftList: boolean;
  onRows: () => void;
  onReview: () => void;
  onImport: () => void;
} & Omit<SummaryReads, 'isWaiting'>) {
  const [asked] = useState(() => balanceToAsk(summary));
  const [neverSentAdded, setNeverSentAdded] = useState<ReadonlySet<string>>(new Set());
  const [opensNeverSent, setOpensNeverSent] = useState(false);
  useBankImportNeverSentRows(summary.id, {enabled: opensNeverSent});
  const neverSent = {
    onOpened: () => setOpensNeverSent(true),
    added: neverSentAdded,
    onAdded: (ids: readonly string[]) =>
      setNeverSentAdded((current) => new Set([...current, ...ids])),
  };

  return (
    <div data-testid='bank-import-summary'>
      {(summary.rowsDoubtful > 0 || asked) && (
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
          {asked && (
            <div className='py-3.5 first:pt-0'>
              <BalanceQuestion asked={asked} known={known} />
            </div>
          )}
        </div>
      )}
      {summary.statementGaps.length > 0 && (
        <div className='py-3.5 first:pt-0'>
          <StatementGaps summary={summary} known={known} onImport={onImport} />
        </div>
      )}
      <div className='divide-y divide-rule'>
        {hasReminder && <MonthlyReminder reminders={reminders} accountIds={reminderAccountIds} />}
        {summary.accounts.length > 0 && (
          <ImportAccounts accounts={summary.accounts} known={known} />
        )}
        {summary.rowsAdded > 0 && (
          <div>
            <RowsWay
              look='wrapped'
              title={IMPORTED_ROWS_TITLE}
              wasLeft={leftList}
              onOpen={onRows}
            />
          </div>
        )}
      </div>
      <NeverSentRows summary={summary} kind='not_in_bank' {...neverSent} />
      <NeverSentRows summary={summary} kind='removed_by_sync' {...neverSent} />
      <DecidedMatches importId={summary.id} read={matches} keepsRoom={keepsRoom} />
    </div>
  );
}
