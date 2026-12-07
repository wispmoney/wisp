import {useNavigate} from '@tanstack/react-router';

import {PickOneList} from '@/components/shared/pick-one-list';

import type {BankTransactionSortParams} from '../types/bank-transaction';
import {SORTS, SORT_IDS, sortIdOf} from '../utils/bank-transaction-sort';

export function BankTransactionSortPane({sort}: {sort: NonNullable<BankTransactionSortParams>}) {
  const navigate = useNavigate({from: '/transactions/'});
  const current = sortIdOf(sort);
  return (
    <PickOneList
      label='Sort by'
      className='p-2'
      options={SORT_IDS.map((id) => ({
        key: id,
        label: SORTS[id].label,
        isChosen: id === current,
        onChoose: () =>
          void navigate({
            search: (prev) => ({...prev, sort: id === 'newest' ? undefined : SORTS[id].sort}),
          }),
      }))}
    />
  );
}
