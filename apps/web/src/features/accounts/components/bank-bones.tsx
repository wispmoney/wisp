import {LineBone, WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';

import {BankHeading} from './bank-heading';

export function BankBones() {
  return (
    <div role='status' aria-label='Loading accounts' className='visible mt-6'>
      <div aria-hidden>
        <BankHeading
          mark={<LineBone className='size-bank-mark' />}
          name={<WordBone className='w-32' />}
          detail={<WordBone className='w-24' />}
          value={<WordBone words={ACCOUNT_WORDS[0].value} />}
        />
        <RowBones count={2} rows={ACCOUNT_WORDS} />
      </div>
    </div>
  );
}

const ACCOUNT_WORDS = [
  {title: 'Example account', detail: 'Current account · ••4300', value: '€1,000.00'},
];
