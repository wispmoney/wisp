import {useNavigate} from '@tanstack/react-router';
import {Check} from 'lucide-react';

import {CHOICE_LIST, SHEET_CHOICE_ROW} from '@/components/ui/choice-list';
import {cn} from '@/utils/cn';

import type {BankTransactionSortParams} from '../types/bank-transaction';
import {SORTS, SORT_IDS, sortIdOf} from '../utils/bank-transaction-sort';

export function BankTransactionSortPane({sort}: {sort: NonNullable<BankTransactionSortParams>}) {
  const navigate = useNavigate({from: '/transactions/'});
  const current = sortIdOf(sort);
  return (
    <div role='radiogroup' aria-label='Sort by' className={cn(CHOICE_LIST, 'p-2')}>
      {SORT_IDS.map((id) => (
        <button
          key={id}
          type='button'
          role='radio'
          aria-checked={id === current}
          onClick={() =>
            void navigate({
              search: (prev) => ({...prev, sort: id === 'newest' ? undefined : SORTS[id].sort}),
            })
          }
          className={cn(SHEET_CHOICE_ROW, 'flex items-center justify-between')}
        >
          {SORTS[id].label}
          {id === current && <Check aria-hidden='true' className='size-4 text-primary' />}
        </button>
      ))}
    </div>
  );
}
