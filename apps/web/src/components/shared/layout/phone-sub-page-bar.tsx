import {Link, type LinkProps, useRouter} from '@tanstack/react-router';
import {ChevronLeft} from 'lucide-react';
import {type ReactNode, useContext, useState} from 'react';
import {createPortal} from 'react-dom';

import {useIsMobile} from '@/hooks/use-is-mobile';
import {stepsBackTo} from '@/utils/history-trail';

import {SetSlotContext, SlotContext} from './phone-sub-page-slot';

/** Gives the phone header a place a sub-page fills with its way back and its title. */
export function PhoneSubPageSlotProvider({children}: {children: ReactNode}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <SetSlotContext.Provider value={setSlot}>
      <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>
    </SetSlotContext.Provider>
  );
}

type PhoneSubPageBarProps = {
  /**
   * Where back leads: a parent page, named for assistive technology ("Back to Settings"), or, for pages opened over any
   * other, `leave` with their path, which returns to the last page outside it (Home when there is none).
   */
  back:
    ({label: string; to: '/settings' | '/insights'} & Pick<LinkProps, 'search'>) | {leave: string};
  /** The page's title, centred in the bar. */
  title?: string;
  /** Centred in place of the title when the title comes with its own controls, such as the month and its arrows. */
  centre?: ReactNode;
};

const BACK =
  'grid size-11 shrink-0 place-items-center rounded-md text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&_svg]:size-6';

/**
 * On phones, a sub-page's header: back and the page's title, centred, replace the logo, Add data and Settings.
 * Renders nothing on desktop, where the page keeps its own way back.
 */
export function PhoneSubPageBar({back, title, centre}: PhoneSubPageBarProps) {
  const slot = useContext(SlotContext);
  const isMobile = useIsMobile();
  const router = useRouter();
  if (!slot || !isMobile) return null;
  return createPortal(
    // Equal side columns keep the title centred on the screen; when it is too long they shrink to what they hold.
    <div
      data-sub-page-bar=''
      className='grid min-w-0 flex-1 grid-cols-[1fr_minmax(0,max-content)_1fr] items-center'
    >
      {'leave' in back ? (
        <button
          type='button'
          onClick={() => {
            // The history holds full paths, with the base path Wisp is served under.
            const base = router.basepath === '/' ? '' : router.basepath;
            const steps = stepsBackTo(
              router.history,
              (path) => !path.startsWith(`${base}${back.leave}`),
            );
            if (steps === null) void router.navigate({to: '/'});
            else router.history.go(-steps);
          }}
          aria-label='Back'
          data-testid='sub-page-back'
          className={BACK}
        >
          <ChevronLeft aria-hidden='true' />
        </button>
      ) : (
        <Link
          to={back.to}
          search={back.search}
          // The page it leads back to is not the one open, even though it contains it.
          activeOptions={{exact: true}}
          aria-label={`Back to ${back.label}`}
          data-testid='sub-page-back'
          className={BACK}
        >
          <ChevronLeft aria-hidden='true' />
        </Link>
      )}
      {centre ??
        (title ? (
          <h1 className='min-w-0 truncate px-1 text-center text-section-title'>{title}</h1>
        ) : (
          <span />
        ))}
    </div>,
    slot,
  );
}
