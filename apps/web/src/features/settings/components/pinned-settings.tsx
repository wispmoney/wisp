import {type ReactNode, useContext, useId} from 'react';
import {createPortal} from 'react-dom';

import {GroupHeading} from '@/components/shared/property-list';

import {PinnedSlotContext} from './pinned-slot-context';

/**
 * Holds part of a section still over (or under) its list while the list scrolls. It sits outside the scroll area: on
 * a fractional display scale, a browser rounds `sticky` rows to a different pixel as the content scrolls, so they
 * shake. Parts of one place stack in the order they first render, so one that can come later shares a parent.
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

/** A section's last group, whose heading stays put while its rows scroll under it. */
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
          <GroupHeading id={headingId} title={title} action={action} />
          {description && (
            <p className='border-b border-border/60 py-2 text-body-small text-muted-foreground'>
              {description}
            </p>
          )}
        </div>
      </PinnedSettings>
      <section aria-labelledby={headingId} className='-mt-2 min-w-0'>
        {children}
      </section>
    </>
  );
}
