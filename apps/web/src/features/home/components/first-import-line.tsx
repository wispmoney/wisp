import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useCurrentAccount} from '@/hooks/use-current-account';
import type {FirstHome} from '@/utils/first-home';

const SORTED = ', sorted into categories';

export function FirstImportLine({imported}: {imported: NonNullable<FirstHome['imported']>}) {
  const {words, rows, at} = imported;
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const {reviewCounts, dataUpdatedAt} = useGetBankTransactionReviewCounts();
  const counts = dataUpdatedAt > at ? reviewCounts : undefined;
  const isSorted =
    counts !== undefined &&
    counts.categorizing === 0 &&
    counts.waiting === 0 &&
    counts.uncategorized < rows;
  return (
    <p className='grid font-text text-copy text-balance text-ink-soft *:col-start-1 *:row-start-1'>
      {currentAccount?.aiCategorizationEnabled && (
        <span
          aria-hidden
          data-words={words + SORTED}
          className='invisible after:content-[attr(data-words)]'
        />
      )}
      <span>{isSorted ? words + SORTED : words}</span>
    </p>
  );
}
