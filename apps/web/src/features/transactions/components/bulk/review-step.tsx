import type {UseQueryResult} from '@tanstack/react-query';
import type {BankTransactionBulkCategoryPreview, BankTransactionCategory} from '@wisp/contracts';

import {FailedRead} from '@/components/core/failed-read';
import {PreviewRow} from '@/components/core/preview-row';
import {Switch} from '@/components/core/switch';
import {loadFailureText} from '@/components/shared/load-failure';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';
import {cn} from '@/utils/cn';

import {shortDate, signedAmount} from '../../utils/lines';
import {CategoryChoiceMark} from '../details/category-step';
import type {BulkDraft} from './bulk-draft';
import {Scope} from './scope';

type Similar = BankTransactionBulkCategoryPreview['transactions'];

const LOOKING = (
  <>
    <span className='sr-only'>Looking for them</span>
    <span className='block h-[1lh] w-40 max-w-full rounded-full bg-surface motion-safe:animate-breathe' />
  </>
);

function similarDetail(rows: Similar, total: number) {
  const merchants = new Set(rows.map(({displayDescription}) => displayDescription)).size;
  if (total === 0) return 'None from these merchants';
  return `${total.toLocaleString()} more from ${merchants === 1 ? 'this merchant' : 'these merchants'}`;
}

export function BulkReviewStep({
  draft,
  preview,
  onIncludeSimilar,
}: {
  draft: BulkDraft & {category: BankTransactionCategory};
  preview: UseQueryResult<BankTransactionBulkCategoryPreview, Error>;
  onIncludeSimilar: (included: boolean) => void;
}) {
  const {transactions: similar = [], total = 0} = preview.data ?? {};
  const older = total - similar.length;
  return (
    <div className='flex flex-col'>
      <div className='flex items-center gap-3 pt-1 pb-3'>
        <CategoryChoiceMark category={draft.category} size='row' />
        <span className='min-w-0'>
          <span className='block font-display text-target text-ink'>
            {formatBankTransactionCategory(draft.category)}
          </span>
          <Scope draft={draft} selected={preview.data?.selected} />
        </span>
      </div>
      <div className='grid border-t border-rule *:col-start-1 *:row-start-1'>
        <div
          className={cn(preview.isError && 'invisible')}
          inert={preview.isError || undefined}
          aria-busy={preview.isPending || undefined}
        >
          <Switch
            label='Include similar transactions'
            detail={preview.isPending ? LOOKING : similarDetail(similar, total)}
            checked={draft.includesSimilar}
            disabled={similar.length === 0}
            onCheckedChange={onIncludeSimilar}
          />
        </div>
        {preview.isError && (
          <FailedRead
            text={loadFailureText("Couldn't find similar transactions", preview.error)}
            onRetry={() => preview.refetch()}
          />
        )}
      </div>
      {draft.includesSimilar && similar.length > 0 && (
        <>
          <ul aria-label='Similar transactions'>
            {similar.map((row) => (
              <li key={row.id}>
                <PreviewRow
                  leading={<CategoryChoiceMark category={row.category} size='preview' />}
                  title={row.displayDescription}
                  detail={[
                    shortDate(row.date, true),
                    row.category ? formatBankTransactionCategory(row.category) : 'Uncategorized',
                    row.action === 'RECHECK' ? 'Categorized again automatically' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  value={signedAmount(Number(row.amount), row.currency)}
                />
              </li>
            ))}
          </ul>
          {older > 0 && (
            <p className='pt-2 text-detail text-ink-quiet'>
              {`Only the newest ${similar.length} can change at once. ${older.toLocaleString()} older ${older === 1 ? 'one stays as it is' : 'ones stay as they are'}.`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
