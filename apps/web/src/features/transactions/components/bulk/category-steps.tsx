import type {UseQueryResult} from '@tanstack/react-query';
import type {BankTransactionBulkCategoryPreview, BankTransactionCategory} from '@wisp/contracts';

import {PreviewRow} from '@/components/core/preview-row';
import {RowBones} from '@/components/core/row-bones';
import {SearchList} from '@/components/core/search-list';
import {Switch} from '@/components/core/switch';
import {LoadErrorState} from '@/components/shared/state-message';
import {PICKABLE_CATEGORIES} from '@/features/banking/utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '@/features/banking/utils/formatters';

import {shortDate, signedAmount} from '../../utils/lines';
import {CategoryChoiceMark} from '../details/category-step';
import type {BulkDraft} from './bulk-draft';
import {Scope} from './scope';

const CATEGORIES = PICKABLE_CATEGORIES.map((category) => ({
  value: category,
  label: formatBankTransactionCategory(category),
  mark: <CategoryChoiceMark category={category} />,
})).sort((a, b) => a.label.localeCompare(b.label));

export function BulkCategoryStep({
  onChoose,
}: {
  onChoose: (category: BankTransactionCategory) => void;
}) {
  return (
    <SearchList
      label='Find category'
      items={CATEGORIES}
      empty='No matching category'
      value={null}
      onValueChange={(value) => onChoose(value as BankTransactionCategory)}
    />
  );
}

type Similar = BankTransactionBulkCategoryPreview['transactions'];

function merchantsOf(rows: Similar) {
  const [first, ...others] = new Set(rows.map(({displayDescription}) => displayDescription));
  return others.length === 0 ? first : 'these merchants';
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
      <div className='border-t border-rule'>
        {preview.isPending && (
          <div className='py-3.5'>
            <RowBones count={1} />
          </div>
        )}
        {preview.isError && (
          <LoadErrorState
            size='section'
            className='pt-4'
            title="Couldn't find similar transactions"
            error={preview.error}
            onRetry={() => preview.refetch()}
          />
        )}
        {preview.data && similar.length === 0 && (
          <p className='py-3.5 text-detail text-ink-quiet'>
            No other transactions from these merchants to change.
          </p>
        )}
        {similar.length > 0 && (
          <Switch
            label='Include similar transactions'
            detail={`${total.toLocaleString()} more from ${merchantsOf(similar)}`}
            checked={draft.includesSimilar}
            onCheckedChange={onIncludeSimilar}
          />
        )}
      </div>
      {draft.includesSimilar && (
        <>
          <ul aria-label='Similar transactions'>
            {similar.map((row) => (
              <li key={row.id}>
                <PreviewRow
                  leading={
                    <CategoryChoiceMark
                      category={row.category}
                      size='row'
                      className='size-preview-mark'
                    />
                  }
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
