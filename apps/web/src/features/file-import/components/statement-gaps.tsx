import type {BankImportSummary} from '@wisp/contracts';
import {CalendarX2} from 'lucide-react';

import {Button} from '@/components/core/button';
import {Mark} from '@/components/core/mark';

import {STATEMENT_GAPS_COPY, formatDateRange, missingAmount} from '../utils/import-format';
import {type KnownAccount, importAccountName} from './use-known-accounts';

export function StatementGaps({
  summary,
  known,
  onImport,
}: {
  summary: BankImportSummary;
  known: Map<string, KnownAccount>;
  onImport: () => void;
}) {
  const named = summary.accounts.length > 1;
  return (
    <section
      aria-label={STATEMENT_GAPS_COPY.title}
      className='flex items-start gap-3.5'
      data-testid='bank-import-statement-gaps'
    >
      <Mark size='way' tone='var(--color-action)' icon={<CalendarX2 />} />
      <div className='min-w-0 flex-1'>
        <h2 className='text-nav-title text-pretty text-ink'>{STATEMENT_GAPS_COPY.title}</h2>
        <p className='mt-0.75 text-detail text-pretty text-ink-quiet'>
          {STATEMENT_GAPS_COPY.description}
        </p>
        <ul className='mt-2.5 flex flex-col gap-2 text-copy'>
          {summary.statementGaps.map((gap, index) => {
            const account = summary.accounts.find(({id}) => id === gap.bankAccountId);
            return (
              <li key={index} className='flex flex-wrap items-baseline justify-between gap-x-4'>
                <span className='min-w-0'>
                  <span className='block text-ink'>{formatDateRange(gap.from, gap.to)}</span>
                  {named && account && (
                    <span className='block text-detail wrap-anywhere text-ink-quiet'>
                      {importAccountName(account, known)}
                    </span>
                  )}
                </span>
                <span className='text-ink-soft tabular-nums'>
                  {missingAmount(gap.amount, gap.currency)}
                </span>
              </li>
            );
          })}
        </ul>
        <Button variant='text' onClick={onImport}>
          {STATEMENT_GAPS_COPY.action}
        </Button>
      </div>
    </section>
  );
}
