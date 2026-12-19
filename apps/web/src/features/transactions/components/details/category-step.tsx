import type {BankTransaction, BankTransactionCategory} from '@wisp/contracts';
import {CircleHelp} from 'lucide-react';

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
  size?: 'choice' | 'row' | 'effect';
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

export function CategoryStep({
  transaction,
  onChoose,
}: {
  transaction: BankTransaction;
  onChoose: (category: BankTransactionCategory) => void;
}) {
  const items = PICKABLE_CATEGORIES.map((category) => ({
    value: category,
    label: formatBankTransactionCategory(category),
    mark: <CategoryChoiceMark category={category} />,
  })).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <SearchList
      label='Find category'
      items={items}
      empty='No matching category'
      value={transaction.category === 'NEEDS_REVIEW' ? null : transaction.category}
      onValueChange={(value) => onChoose(value as BankTransactionCategory)}
    />
  );
}
