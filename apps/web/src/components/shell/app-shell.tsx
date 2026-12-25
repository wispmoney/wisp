import {type ReactNode, useState} from 'react';

import {Wordmark} from '@/components/core/wordmark';
import {InAppContext} from '@/components/shared/layout/in-app';
import {AppPhoneHeader, Held} from '@/components/shared/layout/phone-frame';
import {ProfileButton} from '@/components/shared/layout/profile-button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {useIsWide} from '@/hooks/use-is-wide';

import {AppNav} from './app-nav';
import {AppStateLine} from './app-state-line';
import {keepFocusClearOfNav} from './keep-focus-clear';
import {PAGE_LINK} from './nav-look';
import {useNavInPage} from './use-nav-in-page';

export function AppShell({children}: {children: ReactNode}) {
  const [pageTop, setPageTop] = useState<HTMLElement | null>(null);
  const isNavInPage = useNavInPage();
  const isNavOverPage = !useIsWide() && !isNavInPage;
  return (
    <div data-app-shell='' className='flex h-dvh flex-col bg-paper'>
      <header className='max-wide:contents wide:scroll-lid-paper wide:flex wide:h-chrome wide:shrink-0 wide:items-center wide:gap-mast-gap wide:border-b wide:border-rule wide:px-edge'>
        <div className='flex shrink-0 max-wide:hidden'>
          <Wordmark {...PAGE_LINK} />
        </div>
        <Held framed={isNavInPage} slot={pageTop}>
          <AppNav />
        </Held>
        <AppStateLine place='bar' className='min-w-0 flex-1 basis-0 max-wide:hidden' />
        <div className='flex shrink-0 max-wide:hidden'>
          <ProfileButton />
        </div>
      </header>
      <main className='group/main relative flex min-h-0 min-w-0 flex-1 flex-col transition-[margin] duration-change ease-settle [--ring-room:0px] motion-reduce:transition-none max-wide:[--ring-room:--spacing(0.5)] max-md:has-[[data-frame-slot]:not(:empty)]:[--ring-room:0px] md:has-data-details-rail:mr-84 xl:has-data-details-rail:mr-108'>
        <AppStateLine
          place='strip'
          className='scroll-lid-paper mx-auto flex min-h-[calc(var(--spacing-page-top)-var(--ring-room))] w-full max-w-page shrink-0 px-edge *:-mb-(--ring-room) group-has-data-old-column/main:max-w-none group-has-data-old-column/main:px-4 wide:hidden md:group-has-data-old-column/main:px-6'
        />
        <AppPhoneHeader />
        <ScrollArea
          type='auto'
          className='under-lid min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:block! max-wide:[&>[data-radix-scroll-area-viewport]>div]:pb-dock-band'
          viewportProps={{
            'data-page-scroller': '',
            className: 'lid-room relative overscroll-contain max-md:overscroll-auto',
            onKeyUp: isNavOverPage ? keepFocusClearOfNav : undefined,
          }}
          scrollbarProps={{className: 'z-30'}}
        >
          <div aria-hidden className='h-(--ring-room)' />
          <div ref={setPageTop} className='contents' />
          <InAppContext value={true}>{children}</InAppContext>
        </ScrollArea>
        <div aria-hidden className='dock-fade z-15' />
      </main>
    </div>
  );
}
