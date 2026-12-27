import type {BankTransaction} from '@wisp/contracts';

import {FigureRoom} from '@/components/core/figure';
import {RowBones} from '@/components/core/row-bones';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useListedAmounts} from '@/features/banking/api/use-listed-amounts';
import {useKnownCurrency} from '@/features/reporting-currency/api/use-reporting-currency';
import type {FigureText} from '@/utils/figure-text';

import {DatedRoom} from './dated-room';

const PAYMENTS = [
  {title: 'Example Department Store', category: 'Health and fitness'},
  {title: 'Example Market', category: 'Groceries'},
];
const ACCOUNT = 'Example account';
const AMOUNT = '-€100.00';

export type DatedRows = {count: number; withYear?: boolean; still?: boolean};

export function DatedRowBones({
  count,
  withYear = false,
  still,
  longest,
}: DatedRows & {longest?: FigureText}) {
  const {showsAccounts} = useActiveBankAccounts();
  return (
    <DatedRoom withYear={withYear} longest={longest} className='flex grow flex-col'>
      <RowBones
        count={count}
        still={still}
        rows={PAYMENTS.map(({title, category}) => ({
          lead: withYear ? '30 Sep 2026' : '30 Sep',
          title,
          detail: showsAccounts ? `${category} · ${ACCOUNT}` : category,
          value: AMOUNT,
          cells: [category, showsAccounts ? ACCOUNT : undefined],
        }))}
      />
    </DatedRoom>
  );
}

export function NextRowBones({
  after,
  byDay,
  withYear,
}: {
  after: BankTransaction[];
  byDay: boolean;
  withYear: boolean;
}) {
  const {longest} = useListedAmounts(after, useKnownCurrency());
  if (!byDay) return <DatedRowBones count={2} withYear={withYear} longest={longest} />;
  return (
    <FigureRoom as='column' longest={longest}>
      <RowBones count={2} cells />
    </FigureRoom>
  );
}
