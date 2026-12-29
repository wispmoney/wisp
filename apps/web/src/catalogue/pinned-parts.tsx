import {type ReactNode, useState} from 'react';

import {SearchField} from '@/components/core/field';
import {GroupHeading} from '@/components/core/group-heading';
import {GroupTop} from '@/components/core/group-top';
import {BELOW_SLIM_BAR, BELOW_STEP_TOP, PINNED_SEARCH} from '@/components/core/pinned-search';
import {PropertyGroup} from '@/components/core/property-row';
import {ScrollArea} from '@/components/core/scroll-area';
import {StickyHeading} from '@/components/shared/scrolling-group';
import {SlimBar} from '@/features/transactions/components/categorize/step-header';
import {cn} from '@/utils/cn';

import {Chapter, Specimen, Specimens, Typed} from './parts';

const PassesUnder = () => <div data-loud className='-mx-1.5 h-160 bg-negative' />;

function Scroller({
  name,
  inLayer = false,
  children,
}: {
  name: string;
  inLayer?: boolean;
  children: ReactNode;
}) {
  return (
    <div data-sample={`pinned-${name}`} data-passes-under className='h-64'>
      <div className='scroll-lid-paper -mx-3 h-3 [--lid-over:var(--spacing-hairline)]' />
      <ScrollArea
        label={name}
        className={cn('-mx-3 h-64', inLayer && 'under-lid')}
        viewportClassName={cn('px-3', inLayer && 'lid-room')}
      >
        {children}
      </ScrollArea>
    </div>
  );
}

const PinnedSearch = () => (
  <div className={PINNED_SEARCH}>
    <Typed>{(typed) => <SearchField label='Find category' {...typed} />}</Typed>
  </div>
);

function BelowToolbar() {
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={setToolbar} className='pinned-paper top-0 z-20 pt-2 pb-1'>
        <Typed>{(typed) => <SearchField label='Search transactions' {...typed} />}</Typed>
      </div>
      <GroupTop below={toolbar}>
        <GroupHeading title='Yesterday' value='−€42.10' />
        <PassesUnder />
      </GroupTop>
    </>
  );
}

export function PinnedParts() {
  return (
    <Chapter id='pinned-parts' title='Pinned while the rest scrolls'>
      <Specimens>
        <Specimen state='Search under the slim bar'>
          <Scroller inLayer name='slim-bar'>
            <div className={BELOW_SLIM_BAR}>
              <SlimBar shown title='Example Shop' amount='−€11.71' incoming={false} reason={null} />
              <PassesUnder />
              <PinnedSearch />
              <PassesUnder />
            </div>
          </Scroller>
        </Specimen>
        <Specimen state='Search under the top of a step'>
          <Scroller name='step-top'>
            <header className='pinned-paper step-top font-text text-group'>Step 3 of 4</header>
            <div className={BELOW_STEP_TOP}>
              <PinnedSearch />
              <PassesUnder />
            </div>
          </Scroller>
        </Specimen>
        <Specimen state='Group heading under the search of a page'>
          <Scroller name='toolbar'>
            <BelowToolbar />
          </Scroller>
        </Specimen>
        <Specimen state='Heading of a group of rows'>
          <Scroller name='group'>
            <StickyHeading>
              <p className='font-text text-group'>Everyday</p>
            </StickyHeading>
            <PassesUnder />
          </Scroller>
        </Specimen>
        <Specimen state='Heading of a group of facts'>
          <Scroller name='facts'>
            <PropertyGroup pinned title='In totals'>
              <PassesUnder />
            </PropertyGroup>
          </Scroller>
        </Specimen>
      </Specimens>
    </Chapter>
  );
}
