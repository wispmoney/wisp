import {Link, type LinkProps} from '@tanstack/react-router';
import {ChevronLeft} from 'lucide-react';
import {type ReactNode, useContext, useState} from 'react';
import {createPortal} from 'react-dom';

import {useIsMobile} from '@/hooks/use-is-mobile';

import {SetSlotContext, SlotContext} from './phone-sub-page-slot';

export function PhoneSubPageSlotProvider({children}: {children: ReactNode}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <SetSlotContext.Provider value={setSlot}>
      <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>
    </SetSlotContext.Provider>
  );
}

type PhoneSubPageBarProps = {
  /** The parent page, named for assistive technology ("Back to Insights"). */
  back: {label: string; to: '/insights' | '/accounts'} & Pick<LinkProps, 'search'>;
  title?: string;
  /** Centred in place of the title when the title comes with its own controls, such as the month and its arrows. */
  centre?: ReactNode;
};

const BACK =
  'grid size-11 shrink-0 place-items-center rounded-md text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&_svg]:size-6';

export function PhoneSubPageBar({back, title, centre}: PhoneSubPageBarProps) {
  const slot = useContext(SlotContext);
  const isMobile = useIsMobile();
  if (!slot || !isMobile) return null;
  return createPortal(
    // Equal side columns keep the title centred on the screen; when it is too long they shrink to what they hold.
    <div
      data-sub-page-bar=''
      className='grid min-w-0 flex-1 grid-cols-[1fr_minmax(0,max-content)_1fr] items-center'
    >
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
