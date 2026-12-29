import {type ReactNode, useState} from 'react';

import {keepFocusClear} from '@/components/core/keep-focus-clear';
import {ScrollEdge} from '@/components/core/scroll-edge';
import {Wordmark} from '@/components/core/wordmark';
import {InAppContext} from '@/components/shared/layout/in-app';
import {AppPhoneHeader, Held} from '@/components/shared/layout/phone-frame';
import {SettingsButton} from '@/components/shared/layout/settings-button';
import {ScrollArea} from '@/components/ui/scroll-area';
import {SearchButton} from '@/features/quick-search/components/search-button';
import {ToDoButton} from '@/features/to-do/components/to-do-button';
import {useIsWide} from '@/hooks/use-is-wide';
import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {pageScroller} from '@/utils/page-scroller';

import {AppNav} from './app-nav';
import {AppStateLine} from './app-state-line';
import {BAR, BAR_NAME, BAR_STATE, BAR_TOOLS, MAIN, SHELL, STATE_STRIP} from './shell-look';
import {useIsDockless} from './use-is-dockless';
import {useNavInPage} from './use-nav-in-page';

export function AppShell({children}: {children: ReactNode}) {
  const [pageTop, setPageTop] = useState<HTMLElement | null>(null);
  const [pageStart, isScrolled] = useScrolledAbove();
  const isNavInPage = useNavInPage();
  const isDockless = useIsDockless();
  const isWide = useIsWide();
  const isNavOverPage = !isWide && !isNavInPage && !isDockless;
  return (
    <div data-app-shell='' data-scrolled={isScrolled || undefined} className={SHELL}>
      <header className={BAR}>
        <div className={BAR_NAME}>
          <Wordmark />
        </div>
        <Held framed={isNavInPage} slot={pageTop}>
          {!isDockless && <AppNav />}
        </Held>
        <AppStateLine place='bar' className={BAR_STATE} />
        <div className={BAR_TOOLS}>
          <SearchButton />
          {isWide && <ToDoButton />}
          <SettingsButton />
        </div>
      </header>
      <main className={MAIN}>
        <AppStateLine place='strip' className={STATE_STRIP} />
        <AppPhoneHeader />
        <ScrollArea
          type='auto'
          className='min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:block! max-wide:[&>[data-radix-scroll-area-viewport]>div]:pb-dock-band'
          viewportProps={{
            'data-page-scroller': '',
            className: 'relative overscroll-contain max-md:overscroll-auto',
            onKeyUp: isNavOverPage ? keepFocusClear : undefined,
          }}
          scrollbarProps={{className: 'z-30'}}
        >
          <div ref={pageStart} aria-hidden className='absolute inset-x-0 top-0 h-px' />
          <div ref={setPageTop} className='contents' />
          <InAppContext value={true}>{children}</InAppContext>
        </ScrollArea>
        <ScrollEdge scrollerOf={pageScroller} />
        {!isDockless && <div aria-hidden className='dock-fade z-15' />}
      </main>
    </div>
  );
}
