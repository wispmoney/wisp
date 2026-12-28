import type {ReactNode} from 'react';

import {WordBone} from '@/components/core/line-bone';
import {RowLink} from '@/components/core/row';
import type {BankTransactionFilterParams} from '@/features/banking/types/bank-transaction';
import {cn} from '@/utils/cn';

import {useOrganizeForm} from './organize-form';

export function CountRow({
  mark,
  name,
  count,
  opens,
  filter,
}: {
  mark: ReactNode;
  name: string;
  count: number | 'loading' | 'unknown';
  opens: string;
  filter: BankTransactionFilterParams;
}) {
  const {leaveBy} = useOrganizeForm();
  const value = () => {
    if (count === 'loading') return <WordBone className='w-8' />;
    if (count === 'unknown') return undefined;
    return (
      <span className={cn(count === 0 && 'text-ink-quiet')}>
        {count.toLocaleString()}
        <span className='sr-only'> {count === 1 ? 'transaction' : 'transactions'}</span>
      </span>
    );
  };
  return (
    <RowLink
      to='/transactions'
      search={filter}
      data-opens={opens}
      onClick={({currentTarget}) => leaveBy(currentTarget)}
      leading={mark}
      title={<bdi>{name}</bdi>}
      value={value()}
    />
  );
}
