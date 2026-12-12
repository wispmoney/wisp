import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

import type {MoneyFlow} from '../utils/money-flow';
import {FLOW_COLUMNS, MoneyFlowDiagram} from './money-flow-diagram';
import {MoneyFlowLists} from './money-flow-lists';
import type {FlowLinks} from './money-flow-node';

export function MoneyFlowView({
  flow,
  currency,
  ...links
}: {flow: MoneyFlow; currency: string | null} & FlowLinks) {
  const View = useIsMobile() ? MoneyFlowLists : MoneyFlowDiagram;
  return <View flow={flow} currency={currency} links={links} />;
}

const SOURCES = [80, 20];
const CATEGORIES = [40, 22, 16, 12, 10];

export function MoneyFlowPlaceholder() {
  return useIsMobile() ? (
    <ul aria-hidden='true' className='grid grid-cols-1'>
      {[...SOURCES, ...CATEGORIES].map((share) => (
        <li key={share} className='flex min-h-11 items-center justify-between text-body-small'>
          <TextBone className='w-[10em]' />
          <TextBone className='w-[5em]' />
        </li>
      ))}
    </ul>
  ) : (
    <div aria-hidden='true' className={cn('h-full pt-8', FLOW_COLUMNS)}>
      <PlaceholderSide shares={SOURCES} className='flex-row-reverse' />
      <span />
      <Bone className='h-full rounded-xs' />
      <span />
      <PlaceholderSide shares={CATEGORIES} />
    </div>
  );
}

function PlaceholderSide({shares, className}: {shares: number[]; className?: string}) {
  return (
    <div className='flex min-h-0 flex-col gap-2'>
      {shares.map((share) => (
        <div
          key={share}
          className={cn('flex min-h-0 items-center gap-4 text-body-small', className)}
          style={{flex: `${share} 1 0`}}
        >
          <Bone className='h-full w-2 shrink-0 rounded-xs' />
          <TextBone className='w-[7em]' />
        </div>
      ))}
    </div>
  );
}
