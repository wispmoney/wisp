import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';

import {Checkbox} from '@/components/core/checkbox';
import {FailedLoad} from '@/components/core/failed-load';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';
import type {Failure} from '@/hooks/use-held-failure';
import {signedAmount} from '@/utils/format-currency';

import {useWhenAndWhere} from '../../hooks/use-when-and-where';

type Earlier = {category: BankTransactionCategory; payments: BankTransaction[]};

export function Payments({
  payments,
  earlier,
  failure,
  ticked,
  locked,
  onTick,
}: {
  payments: BankTransaction[];
  earlier: Earlier[];
  failure: Failure | undefined;
  ticked: ReadonlySet<string>;
  locked: boolean;
  onTick: (id: string, on: boolean) => void;
}) {
  const whenAndWhere = useWhenAndWhere();
  const ticks = (rows: BankTransaction[]) =>
    rows.map((row) => (
      <Checkbox
        key={row.id}
        checked={ticked.has(row.id)}
        disabled={locked}
        onCheckedChange={(on) => onTick(row.id, on)}
      >
        <span className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-ink'>
          <span className='min-w-0 text-detail wrap-anywhere text-ink-quiet'>
            {whenAndWhere(row)}
          </span>
          <span className='ml-auto text-amount whitespace-nowrap tabular-nums'>
            {signedAmount(Number(row.amount), row.currency)}
          </span>
        </span>
      </Checkbox>
    ));
  return (
    <div className='mb-2 border-b border-rule pb-2'>
      <div role='group' aria-label='Transactions'>
        {ticks(payments)}
      </div>
      {earlier.map(({category, payments: rows}) => {
        const title = `Already in ${formatBankTransactionCategory(category)}`;
        return (
          <div key={category} role='group' aria-label={title}>
            <h4 className='pt-3 pb-1 font-text text-group text-ink-quiet'>{title}</h4>
            {ticks(rows)}
          </div>
        );
      })}
      {failure && (
        <FailedLoad
          size='line'
          title="Couldn't load this merchant's transactions"
          failure={failure}
        />
      )}
    </div>
  );
}
