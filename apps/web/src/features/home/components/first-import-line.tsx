import {useGetBankTransactionReviewCounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {summaryLine} from '@/features/file-import/utils/import-format';
import {useCurrentAccount} from '@/hooks/use-current-account';

import {useSortedRows} from '../api/use-sorted-rows';
import {isSortingDone, sortedWords, togetherOf} from '../utils/first-import';

const Room = ({words}: {words: string}) => (
  <span aria-hidden data-words={words} className='invisible after:content-[attr(data-words)]' />
);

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
  const known = sortedWords(rows, isDone ? sorted : undefined);
  const longest = isOn ? sortedWords(rows + 1, rows) : '';
  return (
    <p className='grid font-text text-copy text-ink-soft *:col-start-1 *:row-start-1 max-wide:-mb-4 max-wide:pt-4'>
      <Room words={words + longest} />
      <span>
        {words}
        {known || <Room words={longest} />}
      </span>
    </p>
  );
}
