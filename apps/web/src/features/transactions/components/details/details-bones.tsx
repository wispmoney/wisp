import type {RecurringSeriesDirection} from '@wisp/contracts';

import {FoldBones} from '@/components/core/fold';
import {IdentityBones} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {MarkBone} from '@/components/core/mark';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {recurringName} from '@/features/banking/utils/recurring-format';

import {RECURRING_ROOM} from '../../utils/details';
import {PaymentsAroundBones} from './payments-around';
import {UnreadRow} from './unread-row';

export function DetailsBones({recurring}: {recurring?: RecurringSeriesDirection}) {
  return (
    <div role='status' aria-label='Loading transaction'>
      <IdentityBones />
      <PropertyGroup>
        <PropertyRow
          loading
          label={<WordBone className='w-16' />}
          mark={<MarkBone size='cell' />}
        />
        {['w-8', 'w-9', 'w-14'].map((width) => (
          <PropertyRow key={width} loading label={<WordBone className={width} />} />
        ))}
      </PropertyGroup>
      {recurring && <UnreadRow title={recurringName(recurring)} {...RECURRING_ROOM} />}
      <UnreadRow title='Merchant' words='Example Department Store · 12 transactions' />
      <FoldBones />
      <PaymentsAroundBones
        isRecurring={recurring !== undefined}
        noun={recurring === 'INCOME' ? 'transaction' : 'payment'}
      />
    </div>
  );
}
