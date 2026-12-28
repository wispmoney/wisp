import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {summaryLine} from '@/features/file-import/utils/import-format';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {useSortedRows} from '../api/use-sorted-rows';
import {isSortingDone, sortedWords, togetherOf} from '../utils/first-import';

export function FirstImportLine({importIds}: {importIds: readonly string[]}) {
  const {data: imports = []} = useBankImports();
  const {ids, ...added} = togetherOf(imports, importIds);
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const isOn = currentAccount?.aiCategorizationEnabled;
  const {reviewCounts, isError, fetchStatus} = useGetBankTransactionReviewCounts();
  const isDone = isSortingDone(isOn, reviewCounts);
  const sorted = useSortedRows(ids, isDone && !isError && fetchStatus === 'idle');
  const rows = added.rowsAdded;
  if (rows === 0) return null;
  const words = summaryLine({...added, rowsAlreadyPresent: 0, rowsDoubtful: 0});
  return (
    <p className='grid font-text text-copy text-balance text-ink-soft *:col-start-1 *:row-start-1'>
      {isOn && (
        <span
          aria-hidden
          data-words={words + sortedWords(rows + 1, rows)}
          className='invisible after:content-[attr(data-words)]'
        />
      )}
      <span>{words + sortedWords(rows, isDone ? sorted : undefined)}</span>
    </p>
  );
}
