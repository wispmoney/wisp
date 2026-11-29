import type {ReactNode} from 'react';

import {Command, CommandInput, CommandList} from '@/components/ui/command';
import {ScrollArea} from '@/components/ui/scroll-area';

/**
 * A filter's options inside "+ Add filter": they alone scroll, in the app's own scrollbar, and the box grows with them
 * up to the control's height. Rows keep the box's width, so a long value is cut short rather than pushing it wider.
 */
export function FilterPaneScroll({children}: {children: ReactNode}) {
  return (
    <ScrollArea
      type='auto'
      className='flex min-h-0 flex-auto flex-col [&_[data-radix-scroll-area-viewport]>div]:block!'
      data-testid='bank-transaction-filters-scroll-area'
    >
      <div className='p-2'>{children}</div>
    </ScrollArea>
  );
}

/** A filter's pick list: its search, if it has one, stays above the options that scroll. */
export function FilterCommand({search, children}: {search?: string; children: ReactNode}) {
  return (
    // On a phone each option is a 48px row, a thumb's reach apart, with a box big enough to see at a glance.
    <Command className='min-h-0 flex-auto rounded-none bg-transparent max-md:**:[[cmdk-item]]:min-h-12 max-md:**:[[cmdk-item]]:gap-3'>
      {search && (
        <div className='shrink-0 px-2 pt-2'>
          <CommandInput placeholder={search} />
        </div>
      )}
      <FilterPaneScroll>
        <CommandList className='max-h-none overflow-visible'>{children}</CommandList>
      </FilterPaneScroll>
    </Command>
  );
}
