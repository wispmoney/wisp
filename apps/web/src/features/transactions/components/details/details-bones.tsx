import type {RecurringSeriesDirection} from '@wisp/contracts';

import {FoldBones} from '@/components/core/fold';
import {IdentityBones} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {MarkBone} from '@/components/core/mark';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {RowIcon} from '@/components/core/row-icon';
import {recurringName} from '@/features/banking/utils/recurring-format';
import {dotted} from '@/utils/dotted';

import {OPENS, RECURRING_ROOM} from '../../utils/details';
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
      {recurring && (
        <UnreadRow icon={OPENS.recurring} title={recurringName(recurring)} {...RECURRING_ROOM} />
      )}
      <UnreadRow
        icon={OPENS.merchant}
        title='Merchant'
        words={dotted(['Example Shop', '100\u00a0transactions'])}
      />
      <FoldBones leading={<RowIcon icon={OPENS.bankDetails} />} />
      <PaymentsAroundBones
        isRecurring={recurring !== undefined}
        noun={recurring === 'INCOME' ? 'transaction' : 'payment'}
      />
    </div>
  );
}
