import type {ReactNode} from 'react';

import {BoneOver, LineBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {LoadingLabel} from '@/components/shared/loading';

import {HOME_SECTIONS} from '../utils/section-names';
import {SectionTop, type SectionTopProps} from './section-top';

type SectionBones = SectionTopProps & {count: number};

export function ActionBone({children}: {children: ReactNode}) {
  return (
    <span className='mr-0.75 flex'>
      <BoneOver>{children}</BoneOver>
    </span>
  );
}

export function SectionRowBones({
  part,
  count,
  still,
}: Pick<SectionBones, 'part' | 'count'> & {still?: boolean}) {
  return (
    <>
      {part === 'categories' && (
        <div className='pt-1 pb-2'>
          <LineBone className='h-share-bar w-full' />
        </div>
      )}
      <RowBones
        count={count}
        cells={part === 'latest' && 'dated'}
        lines={part === 'categories' ? 1 : 2}
        end={part === 'standsOut' ? 'icon' : 'amount'}
        still={still}
      />
    </>
  );
}

export function HomeBones({label, sections}: {label?: string; sections: SectionBones[]}) {
  return (
    <div aria-busy>
      {label && <LoadingLabel>{label}</LoadingLabel>}
      <div aria-hidden className='flex flex-col gap-8'>
        {sections.map(({part, count, action, ...heading}) => (
          <div key={part} data-bones={part}>
            <SectionTop
              part={part}
              {...heading}
              title={<BoneOver>{heading.title ?? HOME_SECTIONS[part]}</BoneOver>}
              action={part === 'latest' ? <ActionBone>{action}</ActionBone> : action}
            />
            <SectionRowBones part={part} count={count} />
          </div>
        ))}
      </div>
    </div>
  );
}
