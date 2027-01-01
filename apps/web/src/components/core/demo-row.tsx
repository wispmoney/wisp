import type {ReactNode} from 'react';

import {StateLine} from './state-line';

export const DEMO_ROW = 'flex min-h-demo-line w-full shrink-0 items-center';

export const DemoRow = ({children}: {children: ReactNode}) => (
  <div className={DEMO_ROW}>
    <StateLine look='demo' place='strip' parts={['made-up data']} action={children} />
  </div>
);
