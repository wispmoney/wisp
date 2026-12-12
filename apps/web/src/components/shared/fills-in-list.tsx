import type {LucideIcon} from 'lucide-react';

import {PageSection, SectionRows} from './page-section';

export type FillsIn = {icon: LucideIcon; title: string; detail: string};

/** What a page without data will hold, and when. */
export function FillsInList({items}: {items: readonly FillsIn[]}) {
  return (
    <PageSection title='What fills in here'>
      <SectionRows>
        {items.map(({icon: Icon, title, detail}) => (
          <li
            key={title}
            className='grid min-h-15 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-2'
          >
            <span
              aria-hidden='true'
              className='grid size-9 place-items-center rounded-full border transaction-tile'
            >
              <Icon className='size-4' />
            </span>
            <span className='min-w-0'>
              <span className='block text-body'>{title}</span>
              <span className='block text-body-small text-muted-foreground'>{detail}</span>
            </span>
          </li>
        ))}
      </SectionRows>
    </PageSection>
  );
}
