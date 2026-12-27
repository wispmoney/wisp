import type {BankImportSummary} from '@wisp/contracts';
import {CalendarX2} from 'lucide-react';

import {Button} from '@/components/core/button';
import {Mark} from '@/components/core/mark';
import {RowLine} from '@/components/core/row';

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
        <h2 className='text-nav-title text-balance text-ink'>{STATEMENT_GAPS_COPY.title}</h2>
        <p className='mt-0.75 text-detail text-balance text-ink-quiet'>
          {STATEMENT_GAPS_COPY.description}
        </p>
        <ul className='mt-1'>
          {summary.statementGaps.map((gap, index) => {
            const account = summary.accounts.find(({id}) => id === gap.bankAccountId);
            return (
              <li key={index}>
                <RowLine
                  look='wrapped'
                  title={formatDateRange(gap.from, gap.to)}
                  detail={named && account && importAccountName(account, known)}
                  value={missingAmount(gap.amount, gap.currency)}
                />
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
