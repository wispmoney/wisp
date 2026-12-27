import type {BankTransaction} from '@wisp/contracts';

import {FigureRoom} from '@/components/core/figure';
import {RowBones} from '@/components/core/row-bones';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import type {FigureText} from '@/utils/figure-text';

import {useListedAmounts} from '../hooks/use-listed-amounts';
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
  still?: boolean;
};

export function DatedRowBones({
  count,
  withYear = false,
  withoutCategory = false,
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
          const [first, second] = [!withoutCategory && category, showsAccounts && ACCOUNT].filter(
            (words) => words !== false,
          );
          return {
            lead: withYear ? '30 Sep 2026' : '30 Sep',
            title,
            detail: second ? `${first} · ${second}` : first,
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
}: {
  after: BankTransaction[];
  byDay: boolean;
  withYear: boolean;
  withoutCategory?: boolean;
}) {
  const {longest} = useListedAmounts(after);
  if (!byDay) return <DatedRowBones count={2} {...{withYear, withoutCategory, longest}} />;
  return (
    <FigureRoom as='column' longest={longest}>
      <RowBones count={2} cells />
    </FigureRoom>
  );
}
