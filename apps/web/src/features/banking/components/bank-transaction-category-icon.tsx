import {BankTransactionCategory} from '@wisp/contracts';
import {RefreshCw, Tags} from 'lucide-react';

import {cn} from '@/utils/cn';

import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';

type BankTransactionCategoryIconProps = {
  category: BankTransactionCategory | null;
  activity?: boolean;
  className?: string;
  iconClassName?: string;
  'data-testid'?: string;
};

/**
 * A category's mark: its line icon in its colour. Own transfers and currency exchanges show the grey transfer icon,
 * no category the grey tags icon.
 */
export function BankTransactionCategoryIcon({
  category,
  activity = false,
  className,
  iconClassName,
  'data-testid': testId,
}: BankTransactionCategoryIconProps) {
  const meta = !activity && category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const neutralIcon = activity ? RefreshCw : Tags;
  const Icon = meta?.icon ?? neutralIcon;

  return (
    <span
      aria-hidden='true'
      data-testid={testId}
      className={cn(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center',
        !meta && 'text-muted-foreground',
        className,
      )}
      style={meta ? {color: meta.color} : undefined}
    >
      <Icon className={cn('h-3.5 w-3.5', iconClassName)} strokeWidth={1.8} />
    </span>
  );
}
