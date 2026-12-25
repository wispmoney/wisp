import {
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
  type Ref,
  useRef,
  useState,
} from 'react';

import {PhoneFrameTop} from '@/components/shared/layout/phone-frame';
import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {cn} from '@/utils/cn';

import {useMeasured} from './use-measured';

type PageColumnsProps = {
  ref?: Ref<HTMLDivElement>;
  main: ReactNode;
  side?: ReactNode;
  sideLabel?: string;
  className?: string;
};

type PageFrameProps = ComponentProps<'div'> & {
  phoneRow?: ReactNode;
};

export function PageFrame({phoneRow, className, children, ...props}: PageFrameProps) {
  return (
    <div
      className={cn(
        'mx-auto w-full max-w-page px-edge wide:pt-page-top',
        phoneRow && 'short:has-data-framed-title:pt-3.5',
        className,
      )}
      {...props}
    >
      {phoneRow && <PhoneRow>{phoneRow}</PhoneRow>}
      {children}
    </div>
  );
}

function PhoneRow({children}: {children: ReactNode}) {
  const [marker, stuck] = useScrolledAbove();
  return (
    <>
      <div
        ref={marker}
        aria-hidden
        className='relative -top-2.75 flow-root max-md:top-0 max-md:-mb-px max-md:h-px'
      />
      <PhoneFrameTop>
        <div
          data-testid='page-title-row'
          data-frame-row=''
          data-stuck={stuck || undefined}
          className='flex items-center gap-2 bg-paper px-edge max-md:mx-auto max-md:max-w-page max-md:min-w-0 max-md:flex-1 max-md:flex-wrap max-sm:gap-1 wide:hidden md:-mx-edge'
        >
          {children}
        </div>
      </PhoneFrameTop>
    </>
  );
}

export function TitleRow({ref, children}: {ref?: Ref<HTMLElement>; children: ReactNode}) {
  const [marker, stuck] = useScrolledAbove();
  return (
    <>
      <div ref={marker} aria-hidden />
      <header
        ref={ref}
        data-testid='page-title-row'
        data-stuck={stuck || undefined}
        className='pinned-paper top-0 z-20 flex items-center gap-2 border-b border-transparent transition-colors duration-change data-stuck:border-rule short:top-auto'
      >
        {children}
      </header>
    </>
  );
}

export function SideColumn({label, children}: {label?: string; children: ReactNode}) {
  const side = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(0);
  useMeasured(
    side,
    'side',
    () => [],
    ({offsetHeight}) => setRoom(offsetHeight),
  );
  return (
    <div className='hidden wide:block wide:min-w-0 wide:border-l wide:border-rule wide:pl-columns'>
      <aside
        ref={side}
        aria-label={label}
        className='pinned-if-whole flex flex-col'
        style={{'--side-room': `${room}px`} as CSSProperties}
      >
        {children}
      </aside>
    </div>
  );
}

export function PageColumns({ref, main, side, sideLabel, className}: PageColumnsProps) {
  return (
    <div
      ref={ref}
      className={cn(
        'wide:grid wide:grid-cols-[minmax(0,1.75fr)_minmax(var(--spacing-side),1fr)] wide:gap-columns',
        className,
      )}
    >
      <div className='min-w-0'>{main}</div>
      {side && <SideColumn label={sideLabel}>{side}</SideColumn>}
    </div>
  );
}
