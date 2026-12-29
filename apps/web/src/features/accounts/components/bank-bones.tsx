import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';

import {BankLabel} from './bank-label';

const ACCOUNT_WORDS = {
  title: 'Example account',
  detail: 'Current account · ••4300',
  value: '€1,000.00',
};

export function BankBones() {
  return (
    <div role='status' aria-label='Loading accounts' className='visible mt-6'>
      <div aria-hidden>
        <BankLabel
          name={<WordBone className='w-32' />}
          total={<WordBone words={ACCOUNT_WORDS.value} />}
        />
        <RowBones count={2} rows={[ACCOUNT_WORDS]} />
      </div>
    </div>
  );
}
