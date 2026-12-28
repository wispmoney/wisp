import {ChartNoAxesColumn, Repeat, Shapes} from 'lucide-react';

import {type FillsIn, FillsInList} from '@/components/shared/fills-in-list';
import {AddDataReminder} from '@/features/add-data/components/add-data-reminder';
import {AddFirstData} from '@/features/add-data/components/add-first-data';

import {HomeStack} from './home-stack';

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
    <HomeStack startsWithText>
      <AddFirstData after={<AddDataReminder />} />
      <FillsInList items={FILLS_IN} />
    </HomeStack>
  );
}
