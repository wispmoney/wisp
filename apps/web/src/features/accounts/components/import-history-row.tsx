import {FoldStep} from '@/components/core/fold';
import {useAddData} from '@/features/add-data/use-add-data';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {formatCount} from '@/features/file-import/utils/import-format';
import {useKnownSize} from '@/hooks/use-known-size';

const NAME = 'Import history';

export function ImportHistoryRow() {
  const {openHistory} = useAddData();
  const {data: imports, state} = useBankImports();
  const count = useKnownSize('imports', imports?.length);
  if (state === 'off' || !count) return null;
  const toReview = (imports ?? []).reduce((sum, {rowsDoubtful}) => sum + rowsDoubtful, 0);
  return (
    <FoldStep
      title={NAME}
      value={
        toReview > 0 && <span className='text-attention'>{formatCount(toReview)} to review</span>
      }
      data-returns-as={NAME}
      onClick={openHistory}
    />
  );
}
