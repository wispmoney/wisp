import {X} from 'lucide-react';

import {InlineLink} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';

import {MAIN_CURRENCY_ROW} from '../hooks/use-lands-here';

export function CurrencyNote({currency, close}: {currency: string; close: () => void}) {
  return (
    <section
      aria-label='Main currency'
      className='flex min-h-control items-center gap-x-2 font-text text-control text-ink-quiet'
    >
      <p className='min-w-0 flex-1 text-pretty'>
        Totals are in {currency}. You can change this in{' '}
        <InlineLink to='/settings/preferences' state={{landsOn: MAIN_CURRENCY_ROW}}>
          Settings
        </InlineLink>
        .
      </p>
      <IconButton label='Close' icon={<X />} onClick={close} />
    </section>
  );
}
