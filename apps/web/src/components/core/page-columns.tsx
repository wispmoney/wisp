import {type ComponentProps, type ReactNode, type Ref, useState} from 'react';

import {PhoneFrameTop} from '@/components/shared/layout/phone-frame';
import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {cn} from '@/utils/cn';

import {GroupTop} from './group-top';
import {useWide} from './use-wide';

type PageColumnsProps = {
  ref?: Ref<HTMLDivElement>;
  minHeight?: number;
  main: ReactNode;
  side?: ReactNode;
  sideLabel?: string | null;
  sideScrolls?: boolean;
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
          className='flex items-center gap-x-2 bg-paper px-edge *:has-[+h1]:mr-1 max-md:mx-auto max-md:max-w-page max-md:min-w-0 max-md:flex-1 max-md:flex-wrap max-sm:gap-x-1 max-sm:*:has-[+h1]:mr-2 wide:hidden md:-mx-edge max-md:[&>:has(+h1)+h1]:flex-1'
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
        className='pinned-paper top-0 z-20 flex items-center gap-2 border-b border-transparent transition-colors duration-change *:has-[+h1]:mr-1 data-stuck:border-rule short:top-auto'
      >
        {children}
      </header>
    </>
  );
}

export function UnderTitleRow({title, children}: {title: ReactNode; children: ReactNode}) {
  const wide = useWide();
  const [titleRow, setTitleRow] = useState<HTMLElement | null>(null);
  return (
    <>
      {wide && <TitleRow ref={setTitleRow}>{title}</TitleRow>}
      <GroupTop below={titleRow}>{children}</GroupTop>
    </>
  );
}

export function SideColumn({
  label,
  scrolls = false,
  children,
}: {
  label?: string | null;
  scrolls?: boolean;
  children: ReactNode;
}) {
  return (
    <div className='hidden wide:block wide:min-w-0 wide:border-l wide:border-rule wide:pl-columns'>
      <aside
        aria-label={label ?? undefined}
        aria-hidden={label === null || undefined}
        className={cn('flex flex-col', !scrolls && 'sticky top-page-top')}
      >
        {children}
      </aside>
    </div>
  );
}

export function PageColumns({
  ref,
  minHeight,
  main,
  side,
  sideLabel,
  sideScrolls,
  className,
}: PageColumnsProps) {
  return (
    <div
      ref={ref}
      style={{minHeight}}
      className={cn(
        'wide:grid wide:grid-cols-[minmax(0,1.75fr)_minmax(var(--spacing-side),1fr)] wide:gap-columns',
        className,
      )}
    >
      <div className='min-w-0'>{main}</div>
      {side && (
        <SideColumn label={sideLabel} scrolls={sideScrolls}>
          {side}
        </SideColumn>
      )}
    </div>
  );
}
