import {type ReactNode, useContext, useId} from 'react';
import {createPortal} from 'react-dom';

import {GroupHeading} from '@/components/shared/property-list';

import {PinnedSlotContext} from './pinned-slot-context';

/**
 * On a fractional display scale, a browser rounds `sticky` rows to a different pixel as the content
 * scrolls, so they shake.
 */
export function PinnedSettings({
  place = 'top',
  children,
}: {
  place?: 'top' | 'bottom';
  children: ReactNode;
}) {
  const slot = useContext(PinnedSlotContext)[place];
  return slot && createPortal(children, slot);
}

export function ScrollingGroup({
  title,
  description,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <>
      <PinnedSettings>
        <div className='mt-8 first:mt-0 first:pt-0.75 [:empty+&]:mt-0 [:empty+&]:pt-0.75'>
          <GroupHeading id={headingId} title={title} description={description} action={action} />
        </div>
      </PinnedSettings>
      <section aria-labelledby={headingId} className='-mt-2 min-w-0'>
        {children}
      </section>
    </>
  );
}
