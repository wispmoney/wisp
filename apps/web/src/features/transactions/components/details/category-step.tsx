import type {BankTransactionCategory} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {Mark} from '@/components/core/mark';
import {SearchList} from '@/components/core/search-list';
import {
  PICKABLE_CATEGORIES,
  categoryMark,
} from '@/features/banking/utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';

export function CategoryChoiceMark({
  category,
  size = 'choice',
  className,
}: {
  category: BankTransactionCategory | null;
  size?: 'choice' | 'effect' | 'preview' | 'target';
  className?: string;
}) {
  const {icon: Icon, tone} = categoryMark(category);
  return <Mark size={size} className={className} icon={<Icon />} tone={tone} />;
}

export function ChosenCategory({
  category,
  children,
}: {
  category: BankTransactionCategory;
  children: ReactNode;
}) {
  return (
    <div className='flex items-center gap-2.5 pt-3'>
      <CategoryChoiceMark category={category} size='target' />
      <span className='min-w-0'>
        <span className='block font-display text-target text-ink'>
          {formatBankTransactionCategory(category)}
        </span>
        <span className='mt-0.5 block text-detail text-balance wrap-anywhere text-ink-quiet'>
          {children}
        </span>
      </span>
    </div>
  );
}

const CATEGORIES = PICKABLE_CATEGORIES.map((category) => ({
  value: category,
  label: formatBankTransactionCategory(category),
  mark: <CategoryChoiceMark category={category} />,
})).sort((a, b) => a.label.localeCompare(b.label));

export function CategoryStep({
  current,
  reason,
  onChoose,
}: {
  current: BankTransactionCategory | null;
  reason?: string | null;
  onChoose: (category: BankTransactionCategory) => void;
}) {
  return (
    <SearchList
      label='Find category'
      line={reason}
      items={CATEGORIES}
      empty='No matching category'
      value={current === 'NEEDS_REVIEW' ? null : current}
      onValueChange={(value) => onChoose(value as BankTransactionCategory)}
    />
  );
}
