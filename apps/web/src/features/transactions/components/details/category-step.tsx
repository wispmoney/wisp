import type {BankTransactionCategory} from '@wisp/contracts';
import {CircleHelp} from 'lucide-react';
import type {ReactNode} from 'react';

import {Mark} from '@/components/core/mark';
import {SearchList} from '@/components/core/search-list';
import {
  BANK_TRANSACTION_CATEGORY_META,
  PICKABLE_CATEGORIES,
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
  const meta = category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const Icon = meta?.icon ?? CircleHelp;
  return (
    <Mark
      size={size}
      className={className}
      icon={<Icon />}
      tone={meta ? (meta.color as `var(--color-${string})`) : undefined}
    />
  );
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
        <span className='mt-0.5 block truncate text-detail text-ink-quiet'>{children}</span>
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
  onChoose,
}: {
  current: BankTransactionCategory | null;
  onChoose: (category: BankTransactionCategory) => void;
}) {
  return (
    <SearchList
      label='Find category'
      items={CATEGORIES}
      empty='No matching category'
      value={current === 'NEEDS_REVIEW' ? null : current}
      onValueChange={(value) => onChoose(value as BankTransactionCategory)}
    />
  );
}
