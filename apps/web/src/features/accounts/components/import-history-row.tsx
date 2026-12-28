import {FoldStep} from '@/components/core/fold';
import {useAddData} from '@/features/add-data/use-add-data';
import {formatCount} from '@/utils/count';

const NAME = 'Import history';

export function ImportHistoryRow({toReview}: {toReview: number}) {
  const {openHistory} = useAddData();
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
