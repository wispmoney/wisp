import {BankTransactionCategory} from '@wisp/contracts';
import {CircleAlert, RefreshCw, Tags} from 'lucide-react';

import {cn} from '@/utils/cn';

import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';

type BankTransactionCategoryIconProps = {
  category: BankTransactionCategory | null;
  activity?: boolean;
  /** A row still to check has no category to show; `category` and `activity` are ignored. */
  toCheck?: boolean;
  className?: string;
  iconClassName?: string;
  'data-testid'?: string;
};

export function BankTransactionCategoryIcon({
  category,
  activity = false,
  toCheck = false,
  className,
  iconClassName,
  'data-testid': testId,
}: BankTransactionCategoryIconProps) {
  const meta = !toCheck && !activity && category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const neutralIcon = activity ? RefreshCw : Tags;
  const Icon = toCheck ? CircleAlert : (meta?.icon ?? neutralIcon);

  return (
    <span
      aria-hidden='true'
      data-testid={testId}
      className={cn(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center',
        toCheck && 'text-warning',
        !meta && !toCheck && 'text-muted-foreground',
        className,
      )}
      style={meta ? {color: meta.color} : undefined}
    >
      <Icon className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.8} />
    </span>
  );
}
