import {FigureRoom} from '@/components/core/figure';
import {RowBones} from '@/components/core/row-bones';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {cn} from '@/utils/cn';

import {leadRoom} from '../utils/lead-room';

const PAYMENTS = [
  {title: 'Example Department Store', category: 'Health and fitness'},
  {title: 'Example Market', category: 'Groceries'},
];
const ACCOUNT = 'Example account';
const AMOUNT = '-€100.00';

export function DatedRowBones({
  count,
  withYear = false,
  still,
}: {
  count: number;
  withYear?: boolean;
  still?: boolean;
}) {
  const {showsAccounts} = useActiveBankAccounts();
  return (
    <FigureRoom
      as='column'
      longest={{text: AMOUNT}}
      className={cn('flex grow flex-col', leadRoom(withYear))}
    >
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
    </FigureRoom>
  );
}
