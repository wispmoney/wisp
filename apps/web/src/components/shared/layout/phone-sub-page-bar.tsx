import {Link, type LinkProps} from '@tanstack/react-router';
import {ChevronLeft} from 'lucide-react';
import {useContext} from 'react';
import {createPortal} from 'react-dom';

import {useHasPhoneFrame} from '@/hooks/use-has-phone-frame';

import {TopSlotContext} from './phone-frame-slots';

type PhoneSubPageBarProps = {
  /** The parent page, named for assistive technology ("Back to Insights"). */
  back: {label: string; to: '/insights' | '/accounts'} & Pick<LinkProps, 'search'>;
  title?: string;
};

const BACK =
  'grid size-11 shrink-0 place-items-center rounded-md text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&_svg]:size-6';

export function PhoneSubPageBar({back, title}: PhoneSubPageBarProps) {
  const slot = useContext(TopSlotContext);
  const framed = useHasPhoneFrame();
  if (!slot || !framed) return null;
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
      {title ? (
        <h1 className='min-w-0 truncate px-1 text-center text-section-title'>{title}</h1>
      ) : (
        <span />
      )}
    </div>,
    slot,
  );
}
