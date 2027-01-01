import type {ComponentProps} from 'react';

import {InlineLink} from '@/components/core/button';
import {StateLine} from '@/components/core/state-line';
import {demoSource} from '@/utils/demo-source';

export const DemoLine = ({place}: Pick<ComponentProps<typeof StateLine>, 'place'>) => (
  <StateLine
    look='demo'
    place={place}
    parts={['made-up data']}
    action={
      <InlineLink to='/signup' search={demoSource()} isAlone>
        Sign up free
      </InlineLink>
    }
  />
);
