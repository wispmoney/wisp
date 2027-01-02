import {FlaskConical} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

type Props = Omit<ComponentProps<'aside'>, 'className' | 'children'> & {
  place: 'window' | 'page';
  children: ReactNode;
};

const ACTION = 'py-1.5 text-[length:inherit] leading-[inherit]';
export const DEMO_SIGN_UP = `${ACTION} [font-weight:var(--text-link--font-weight)]`;
export const DEMO_LEAVE = `${ACTION} [font-weight:inherit] mx-0 min-h-0 px-0 text-ink-soft`;

export const DemoStripLook = ({place, children, ...props}: Props) => (
  <aside
    data-demo-strip={place}
    className='shrink-0 bg-tint px-edge font-text text-message text-ink-soft forced-colors:border-b'
    {...props}
  >
    <div className='flex min-h-demo-line flex-wrap items-center justify-between gap-x-3 py-1 whitespace-nowrap'>
      <span className='flex items-center'>
        <FlaskConical
          aria-hidden
          className='mr-soft-gap size-[1.1em] shrink-0 icon-stroke max-[360px]:hidden'
        />
        Demo · made-up data
      </span>
      <span className='flex items-center gap-x-3 wide:gap-x-5'>{children}</span>
    </div>
  </aside>
);
