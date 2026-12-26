import type {ComponentProps} from 'react';

import {Tabs} from './tabs';

export const PageSwitch = (props: Omit<ComponentProps<typeof Tabs>, 'wraps' | 'children'>) => (
  <div className='max-wide:pt-2 wide:max-w-side'>
    <Tabs {...props} />
  </div>
);
