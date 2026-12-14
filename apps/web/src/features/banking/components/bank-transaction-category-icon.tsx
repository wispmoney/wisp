import {BankTransactionCategory} from '@wisp/contracts';
import {CircleAlert, RefreshCw, Tags} from 'lucide-react';

import {cn} from '@/utils/cn';

import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';

type BankTransactionCategoryIconProps = {
  category: BankTransactionCategory | null;
  activity?: boolean;
  /** An uncategorized row has no category to show; `category` and `activity` are ignored. */
  uncategorized?: boolean;
  /** In a line of text, before the category's name. */
  inline?: boolean;
  className?: string;
  iconClassName?: string;
  'data-testid'?: string;
};

export function BankTransactionCategoryIcon({
  category,
  activity = false,
  uncategorized = false,
  inline = false,
  className,
  iconClassName,
  'data-testid': testId,
}: BankTransactionCategoryIconProps) {
  const meta =
    !uncategorized && !activity && category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const neutralIcon = activity ? RefreshCw : Tags;
  const Icon = uncategorized ? CircleAlert : (meta?.icon ?? neutralIcon);

  return (
    <span
      aria-hidden='true'
      data-testid={testId}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        inline ? 'mr-1 size-3.5 align-[-0.125em]' : 'size-6',
        uncategorized && 'text-warning',
        !meta && !uncategorized && 'text-muted-foreground',
        className,
      )}
      style={meta ? {color: meta.color} : undefined}
    >
      <Icon className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.8} />
    </span>
  );
}
