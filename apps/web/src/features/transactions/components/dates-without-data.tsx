import {Button} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import type {EmptyPeriod} from '@/features/banking/utils/empty-period';

type DatesWithoutDataProps = {
  empty: EmptyPeriod;
  today: string;
  onDates: (dates: {from: string; to: string}) => void;
  onAllDates: () => void;
};

export function DatesWithoutData({
  empty: {title, detail, goTo},
  today,
  onDates,
  onAllDates,
}: DatesWithoutDataProps) {
  return (
    <EmptyText
      size='page'
      title={title}
      detail={detail}
      step={
        <div className='mt-2.5 flex flex-wrap gap-x-6'>
          {goTo && (
            <Button
              variant='text'
              onClick={() => onDates({from: goTo.start, to: goTo.end > today ? today : goTo.end})}
            >
              Show {goTo.name}
            </Button>
          )}
          <Button variant='text' onClick={onAllDates}>
            Show all dates
          </Button>
        </div>
      }
    />
  );
}
