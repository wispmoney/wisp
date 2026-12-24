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
    <div aria-hidden='true' className='grid grid-cols-1 gap-5'>
      <div>
        <PlaceholderTotal className='pb-1' />
        <PlaceholderRows shares={SOURCES} />
      </div>
      <div>
        <PlaceholderTotal className='pb-2' />
        <Bone className='mb-1 h-4 rounded-sm' />
        <PlaceholderRows shares={CATEGORIES} />
      </div>
    </div>
  ) : (
    <div aria-hidden='true' className='flex h-full flex-col'>
      <p className='pb-5 text-body-small'>
        <TextBone className='w-[17em]' />
      </p>
      <div className={cn('min-h-0 flex-1', FLOW_COLUMNS)}>
        <PlaceholderSide shares={SOURCES} className='flex-row-reverse' />
        <Bone className='h-full opacity-40' />
        <Bone className='h-full rounded-xs' />
        <Bone className='h-full opacity-40' />
        <PlaceholderSide shares={CATEGORIES} />
      </div>
    </div>
  );
}

function PlaceholderTotal({className}: {className: string}) {
  return (
    <p className={cn('text-body-small', className)}>
      <TextBone className='w-[8em]' />
    </p>
  );
}

function PlaceholderRows({shares}: {shares: number[]}) {
  return (
    <ul className='grid grid-cols-1'>
      {shares.map((share) => (
        <li key={share} className='flex min-h-11 items-center gap-2 text-body-small'>
          <Bone className='size-2.5 rounded-xs' />
          <TextBone className='w-[8em]' />
          <TextBone className='ml-auto w-[5em]' />
        </li>
      ))}
    </ul>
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
