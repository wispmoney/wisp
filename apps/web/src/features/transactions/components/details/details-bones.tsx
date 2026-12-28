import {FoldBones} from '@/components/core/fold';
import {IdentityBones} from '@/components/core/identity';
import {WordBone} from '@/components/core/line-bone';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {RuledRowBones} from '@/components/core/row';

import {PaymentsAroundBones} from './payments-around';

export function DetailsBones() {
  return (
    <div role='status' aria-label='Loading transaction'>
      <IdentityBones />
      <PropertyGroup>
        {['w-16', 'w-8', 'w-9', 'w-14'].map((width) => (
          <PropertyRow key={width} loading label={<WordBone className={width} />} />
        ))}
      </PropertyGroup>
      <RuledRowBones />
      <FoldBones />
      <PaymentsAroundBones />
    </div>
  );
}
