import {InlineLink} from '@/components/core/button';
import {MessageFrame} from '@/components/core/message-frame';

import {MAIN_CURRENCY_ROW} from '../hooks/use-lands-here';

export function CurrencyNote({currency, close}: {currency: string; close: () => void}) {
  return (
    <MessageFrame aria-label='Main currency' look='line' onClose={close}>
      <p className='text-pretty'>
        Totals are in {currency}. You can change this in{' '}
        <InlineLink to='/settings/preferences' state={{landsOn: MAIN_CURRENCY_ROW}}>
          Settings
        </InlineLink>
        .
      </p>
    </MessageFrame>
  );
}
