import type {ComponentProps, Ref} from 'react';

import {Tabs} from './tabs';

type PageSwitchProps = Omit<ComponentProps<typeof Tabs>, 'wraps' | 'children'> & {
  ref?: Ref<HTMLDivElement>;
};

export const PageSwitch = ({ref, ...props}: PageSwitchProps) => (
  <div ref={ref} className='max-wide:pt-2 wide:max-w-side'>
    <Tabs {...props} />
  </div>
);
