import {isBankTransactionCategory} from '@wisp/contracts';

import {TruncatedText} from '@/features/dashboard/components/data-tip';
import {cn} from '@/utils/cn';

import {categoryLabel} from '../utils/bank-transaction-category-meta';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

export function ReadoutCategoryIcon({category}: {category: string}) {
  return (
    <BankTransactionCategoryIcon
      category={isBankTransactionCategory(category) ? category : null}
      className='size-4 rounded-sm'
      iconClassName='size-3'
    />
  );
}

export function CategoryName({
  category,
  className,
  labelClassName = 'truncate',
}: {
  category: string;
  className?: string;
  labelClassName?: string;
}) {
  const label = categoryLabel(category);
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <BankTransactionCategoryIcon
        category={isBankTransactionCategory(category) ? category : null}
        className='size-5'
      />
      <TruncatedText className={labelClassName}>{label}</TruncatedText>
    </span>
  );
}
