import {FoldBones} from '@/components/core/fold';
import {IdentityBones} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {MarkBone} from '@/components/core/mark';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';

import {RECURRING_ROOM, USUAL_REASON} from '../../utils/details';
import {PaymentsAroundBones} from './payments-around';
import {HeldDetail, UnreadRow} from './unread-row';

export function DetailsBones({isRecurring = false}: {isRecurring?: boolean}) {
  return (
    <div role='status' aria-label='Loading transaction'>
      <IdentityBones />
      <PropertyGroup>
        <PropertyRow
          loading
          label={<WordBone className='w-16' />}
          mark={<MarkBone size='cell' />}
          detail={<HeldDetail room={[USUAL_REASON]}>{null}</HeldDetail>}
        />
        {['w-8', 'w-9', 'w-14'].map((width) => (
          <PropertyRow key={width} loading label={<WordBone className={width} />} />
        ))}
      </PropertyGroup>
      {isRecurring && <UnreadRow {...RECURRING_ROOM} />}
      <UnreadRow title='Merchant' words='Example Department Store · 12 transactions' />
      <FoldBones />
      <PaymentsAroundBones isRecurring={isRecurring} />
    </div>
  );
}
