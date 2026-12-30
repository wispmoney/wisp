import type {BankImportSummary} from '@wisp/contracts';
import {CalendarX2} from 'lucide-react';

import {Button} from '@/components/core/button';
import {OpenMessage} from '@/components/core/open-message';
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
    <OpenMessage
      icon={<CalendarX2 aria-hidden />}
      aria-label={STATEMENT_GAPS_COPY.title}
      data-testid='bank-import-statement-gaps'
      title={STATEMENT_GAPS_COPY.title}
      detail={STATEMENT_GAPS_COPY.description}
      action={
        <Button variant='text' onClick={onImport}>
          {STATEMENT_GAPS_COPY.action}
        </Button>
      }
    >
      <ul>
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
    </OpenMessage>
  );
}
