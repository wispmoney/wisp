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

export type DatedRows = {
  count: number;
  withYear?: boolean;
  withoutCategory?: boolean;
  onSecondLine?: boolean;
  still?: boolean;
};

export function DatedRowBones({
  count,
  withYear = false,
  withoutCategory = false,
  onSecondLine = false,
  still,
  longest,
}: DatedRows & {longest?: FigureText}) {
  const {showsAccounts} = useActiveBankAccounts();
  return (
    <DatedRoom withYear={withYear} longest={longest} className='flex grow flex-col'>
      <RowBones
        count={count}
        still={still}
        rows={PAYMENTS.map(({title, category}) => {
          const date = withYear ? '30 Sep 2026' : '30 Sep';
          const labels = [!withoutCategory && category, showsAccounts && ACCOUNT].filter(
            (words) => words !== false,
          );
          if (onSecondLine) return {title, detail: [date, ...labels].join(' · '), value: AMOUNT};
          const [first, second] = labels;
          return {
            lead: date,
            title,
            detail: first && labels.join(' · '),
            value: AMOUNT,
            cells: first ? [first, second] : undefined,
            hasCellMark: !withoutCategory,
          };
        })}
      />
    </DatedRoom>
  );
}

export function NextRowBones({
  after,
  byDay,
  withYear,
  withoutCategory,
  onSecondLine,
}: {
  after: BankTransaction[];
  byDay: boolean;
  withYear: boolean;
  withoutCategory?: boolean;
  onSecondLine?: boolean;
}) {
  const {longest} = useListedAmounts(after, useKnownCurrency());
  if (!byDay)
    return <DatedRowBones count={2} {...{withYear, withoutCategory, onSecondLine, longest}} />;
  return (
    <FigureRoom as='column' longest={longest}>
      <RowBones count={2} cells />
    </FigureRoom>
  );
}
