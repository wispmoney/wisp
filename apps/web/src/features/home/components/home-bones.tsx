import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {ShareBar} from '@/components/core/share-bar';
import {LoadingLabel} from '@/components/shared/loading';

import {SectionTop, type SectionTopProps} from './section-top';

type SectionBones = Omit<SectionTopProps, 'title'> & {count: number};

export function SectionRowBones({
  part,
  count,
  still,
}: Pick<SectionBones, 'part' | 'count'> & {still?: boolean}) {
  return (
    <>
      {part === 'categories' && (
        <div className='pt-1 pb-2'>
          <ShareBar parts={[]} filled={0} />
        </div>
      )}
      <RowBones count={count} cells={part === 'latest'} still={still} />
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
              title={<WordBone className='w-40' />}
              action={action && <span className='invisible'>{action}</span>}
            />
            <SectionRowBones part={part} count={count} />
          </div>
        ))}
      </div>
    </div>
  );
}
