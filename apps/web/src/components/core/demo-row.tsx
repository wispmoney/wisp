import {FlaskConical} from 'lucide-react';
import type {ReactNode} from 'react';

export const DEMO_ROW = 'flex min-h-demo-line w-full shrink-0 items-center';

const DOT = <span className='w-state-dot shrink-0 text-center whitespace-pre'>{' · '}</span>;

export const DemoRow = ({children}: {children: ReactNode}) => (
  <div className={DEMO_ROW}>
    <div className='@container w-full'>
      <div className='flex items-center font-text text-message-strip whitespace-nowrap text-ink-quiet'>
        <FlaskConical aria-hidden className='mr-soft-gap size-[1.1em] shrink-0 icon-stroke' />
        <span>Demo</span>
        {DOT}
        <span>made-up data</span>
        {DOT}
        {children}
      </div>
    </div>
  </div>
);
