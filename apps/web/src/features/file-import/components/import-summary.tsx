import type {BankImportNeverSentKind, BankImportSummary} from '@wisp/contracts';
import {CopyCheck, ListX} from 'lucide-react';
import {useState} from 'react';

import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';

import {balanceToAsk} from '../utils/asked-balance';
import {IMPORTED_ROWS_TITLE, possibleDuplicates} from '../utils/import-format';
import type {LeftList} from '../utils/import-step';
import {NEVER_SENT_COPY, NEVER_SENT_KINDS, neverSentCount} from '../utils/never-sent-rows';
import {BalanceQuestion} from './balance-question';
import {DecidedMatches} from './decided-matches';
import {ImportAccounts} from './import-accounts';
import {MonthlyReminder} from './import-reminder';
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
  onNeverSent,
  onReview,
  onImport,
}: {
  summary: BankImportSummary;
  leftList: LeftList | null;
  onRows: () => void;
  onNeverSent: (list: BankImportNeverSentKind) => void;
  onReview: () => void;
  onImport: () => void;
} & Omit<SummaryReads, 'isWaiting'>) {
  const [asked] = useState(() => balanceToAsk(summary));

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
              wasLeft={leftList === 'rows'}
              onOpen={onRows}
            />
          </div>
        )}
        {NEVER_SENT_KINDS.map((kind) => {
          const count = neverSentCount(summary, kind);
          return (
            count > 0 && (
              <div key={kind}>
                <RowsWay
                  look='wrapped'
                  icon={<ListX />}
                  title={NEVER_SENT_COPY[kind].title(count)}
                  detail='Not sent by your bank'
                  wasLeft={leftList === kind}
                  onOpen={() => onNeverSent(kind)}
                />
              </div>
            )
          );
        })}
      </div>
      <DecidedMatches importId={summary.id} read={matches} keepsRoom={keepsRoom} />
    </div>
  );
}
