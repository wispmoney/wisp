import type {ComponentProps, ReactNode} from 'react';

import type {SourceTagSearch} from '@/utils/source-tag';

import {Button, InlineLink} from './button';

type PlaceProps = Omit<ComponentProps<'aside'>, 'className' | 'children'>;

export const DemoStripFrame = ({children, ...props}: PlaceProps & {children: ReactNode}) => (
  <aside
    className='shrink-0 bg-tint px-edge font-text text-message text-ink-soft forced-colors:border-b'
    {...props}
  >
    <div className='flex min-h-demo-line flex-wrap items-center justify-between gap-x-3 py-1 whitespace-nowrap has-disabled:flex-nowrap'>
      <span className='text-control text-ink'>Demo</span>
      <span className='flex min-w-0 items-center gap-x-3 wide:gap-x-5'>{children}</span>
    </div>
  </aside>
);

export const DemoStripLook = ({
  search,
  isLeaving = false,
  hasFailed = false,
  whyOff,
  onLeave,
  ...props
}: PlaceProps & {
  search?: SourceTagSearch;
  isLeaving?: boolean;
  hasFailed?: boolean;
  whyOff?: string;
  onLeave: () => void;
}) => (
  <DemoStripFrame {...props}>
    <InlineLink look='bar' to='/signup' search={search}>
      Sign up free
    </InlineLink>
    <Button variant='bar' busy={isLeaving} failed={hasFailed} whyOff={whyOff} onClick={onLeave}>
      Leave demo
    </Button>
  </DemoStripFrame>
);
