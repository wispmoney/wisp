import {type ReactNode, useState} from 'react';

import {SearchField} from '@/components/core/field';
import {GroupHeading} from '@/components/core/group-heading';
import {GroupTop} from '@/components/core/group-top';
import {BELOW_SLIM_BAR, BELOW_STEP_TOP, PINNED_SEARCH} from '@/components/core/pinned-search';
import {PropertyGroup} from '@/components/core/property-row';
import {ScrollArea} from '@/components/core/scroll-area';
import {StickyHeading} from '@/components/shared/scrolling-group';
import {SlimBar} from '@/features/transactions/components/categorize/step-header';

import {Chapter, Specimen, Specimens} from './parts';

const PassesUnder = () => <div data-passes-under className='-mx-1.5 h-160 bg-negative' />;

function Scroller({name, children}: {name: string; children: ReactNode}) {
  return (
    <div data-sample={`pinned-${name}`} className='h-64'>
      <ScrollArea label={name} className='-mx-3 under-lid h-64' viewportClassName='px-3 lid-room'>
        {children}
      </ScrollArea>
    </div>
  );
}

const PinnedSearch = () => (
  <div className={PINNED_SEARCH}>
    <SearchField label='Find category' />
  </div>
);

function BelowToolbar() {
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={setToolbar} className='pinned-paper top-0 z-20 pt-2 pb-1 [--pinned-rise:0px]'>
        <SearchField label='Search transactions' />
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
          <Scroller name='slim-bar'>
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
            <div className='step-top'>Step 3 of 4</div>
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
