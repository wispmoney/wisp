import {PreviewRow} from '@/components/core/preview-row';
import {TabPanel, Tabs} from '@/components/core/tabs';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {PaymentMark} from '@/features/banking/components/merchant-mark';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {dotted} from '@/utils/dotted';
import {signedAmount} from '@/utils/format-currency';

import {shortDate} from '../../utils/lines';
import {type BulkDraft, mayDifferInTotals} from './bulk-draft';

const EXAMPLES = 3;

function Question({
  leaveOut,
  one,
  hasMovements,
  isAsked,
}: {
  leaveOut: boolean;
  one: boolean;
  hasMovements: boolean;
  isAsked: boolean;
}) {
  const effect = () => {
    if (leaveOut)
      return one
        ? "It stays in your transactions, but income and spending don't count it."
        : "They stay in your transactions, but income and spending don't count them.";
    return one
      ? 'It counts toward income or spending again.'
      : 'They count toward income or spending again.';
  };
  return (
    <div className={cn(!isAsked && 'invisible')}>
      <h3 className='mt-3 pt-display-top font-display text-question text-ink'>
        {leaveOut ? 'Leave out of totals?' : 'Count in totals again?'}
      </h3>
      <p className='pt-2 pb-1.5 text-detail text-ink-quiet'>
        {effect()}
        {!leaveOut && hasMovements && " Own transfers and currency exchanges still don't count."}
      </p>
    </div>
  );
}

export function BulkTotalsStep({
  draft,
  onChange,
}: {
  draft: BulkDraft;
  onChange: (leaveOut: boolean) => void;
}) {
  const {leaveOut, rows, selected} = draft;
  const {rowAccount} = useActiveBankAccounts();
  const canGoEitherWay = mayDifferInTotals(draft);
  const hasMovements = rows.some(({cashFlowTreatment}) => cashFlowTreatment === 'INTERNAL');
  const preview = (
    <>
      <div className='grid *:col-start-1 *:row-start-1'>
        {[true, false]
          .filter((way) => canGoEitherWay || way === leaveOut)
          .map((way) => (
            <Question
              key={String(way)}
              leaveOut={way}
              one={selected === 1}
              hasMovements={hasMovements}
              isAsked={way === leaveOut}
            />
          ))}
      </div>
      <ul aria-label='Transactions to change'>
        {rows.slice(0, EXAMPLES).map((row) => (
          <li key={row.id}>
            <PreviewRow
              leading={<PaymentMark transaction={row} size='preview' />}
              title={resolveBankTransactionDisplayTitle(row)}
              detail={dotted([shortDate(row.date, true), rowAccount(row)])}
              value={signedAmount(Number(row.amount), row.currency)}
            />
          </li>
        ))}
      </ul>
      {selected > EXAMPLES && (
        <p className='pt-1 text-detail text-ink-quiet'>
          and {formatCount(selected - EXAMPLES)} more
        </p>
      )}
    </>
  );
  if (!canGoEitherWay) return preview;
  const chosen = leaveOut ? 'out' : 'in';
  return (
    <Tabs
      label='In totals'
      value={chosen}
      onValueChange={(value) => onChange(value === 'out')}
      items={[
        {value: 'out', label: 'Leave out'},
        {value: 'in', label: 'Count again'},
      ]}
    >
      <TabPanel value={chosen}>{preview}</TabPanel>
    </Tabs>
  );
}
