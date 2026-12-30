import {GroupHeading} from '@/components/core/group-heading';
import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';

export function GroupBones({counts, cells}: {counts: readonly number[]; cells?: boolean}) {
  return (
    <div aria-hidden className='flex flex-col gap-2.75'>
      {counts.map((count, index) => (
        <div key={index} data-stands>
          <GroupHeading title={<WordBone className='w-32' />} />
          <RowBones count={count} cells={cells} />
        </div>
      ))}
    </div>
  );
}
