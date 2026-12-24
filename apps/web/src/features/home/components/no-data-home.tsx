import {ChartNoAxesColumn, Repeat, Shapes} from 'lucide-react';

import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {AddFirstData} from '@/features/add-data/components/add-first-data';

const FILLS_IN: readonly FillsIn[] = [
  {
    icon: Shapes,
    title: 'Where your money goes',
    detail: 'Every transaction sorted into a category',
  },
  {
    icon: ChartNoAxesColumn,
    title: 'This month compared with usual',
    detail: 'After two full months of data',
  },
  {
    icon: Repeat,
    title: 'Bills before they arrive',
    detail: 'Once a payment has repeated a few times',
  },
];

export function NoDataHome() {
  return (
    <div className='flex flex-col gap-8'>
      <AddFirstData />
      <FillsInList items={FILLS_IN} />
    </div>
  );
}
