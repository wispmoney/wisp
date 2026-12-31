import {useLayoutEffect, useRef} from 'react';

import {CodeBlock} from '@/components/core/code-block';
import {EdgeFades} from '@/components/core/edge-fades';
import {GroupHeading} from '@/components/core/group-heading';
import {Row} from '@/components/core/row';
import {ScrollArea} from '@/components/core/scroll-area';
import {ScrollEdge} from '@/components/core/scroll-edge';

const DAYS = ['Today', 'Yesterday', 'Wed 10 June'];
const PAYMENTS = ['Example Shop', 'Example Gym', 'Example Water', 'Example Phone'];

type ScrolledListProps = {sample: 'scroll-edge' | 'scroll-edge-pushed'; scrolledBy: number};

export function ScrolledList({sample, scrolledBy}: ScrolledListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    scroller.current!.scrollTop = scrolledBy;
  }, [scrolledBy]);
  return (
    <div data-sample={sample} className='relative'>
      <ScrollEdge scrollerOf={() => scroller.current} />
      <div
        ref={scroller}
        role='group'
        aria-label={`List scrolled by ${scrolledBy} px`}
        tabIndex={0}
        className='h-60 overflow-y-auto [--group-top:3rem]'
      >
        <div className='pinned-paper top-0 z-20 flex h-12 items-center font-text text-row'>
          Search
        </div>
        <div>
          {DAYS.map((day) => (
            <section key={day} aria-label={day}>
              <GroupHeading title={day} value='−€42.10' />
              <ul>
                {PAYMENTS.map((name) => (
                  <li key={name} className='flex h-16 items-center font-text text-row'>
                    {name}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

const SHOPS = Array.from({length: 20}, (_, index) => `Example Shop ${index + 1}`);

const Shops = () => (
  <ul className='font-text text-row'>
    {SHOPS.map((name) => (
      <li key={name} className='flex h-12 items-center'>
        {name}
      </li>
    ))}
  </ul>
);

const ShopRows = () => (
  <ul data-passes-under className='px-bleed'>
    {SHOPS.map((name) => (
      <li key={name} className='@container/rows min-h-row'>
        <Row title={name} onClick={() => undefined} />
      </li>
    ))}
  </ul>
);

function ShortArea() {
  const area = useRef<HTMLDivElement>(null);
  return (
    <div data-sample='fades-short' className='relative isolate'>
      <div
        ref={area}
        role='group'
        aria-label='Short area'
        tabIndex={0}
        className='h-16 overflow-y-auto'
      >
        <Shops />
      </div>
      <EdgeFades scroller={area} />
    </div>
  );
}

export const FadedLists = () => (
  <div className='flex flex-col gap-6'>
    <div data-sample='fades'>
      <ScrollArea label='Long list' className='h-60'>
        <ShopRows />
      </ScrollArea>
    </div>
    <ShortArea />
    <div data-sample='fades-pinned'>
      <ScrollArea label='Under a heading' className='h-60'>
        <GroupHeading title='Shops' value='−€42.10' />
        <Shops />
      </ScrollArea>
    </div>
    <div data-sample='fades-none'>
      <ScrollArea
        label='Scrolls with the page'
        className='h-12'
        viewportClassName='overflow-visible!'
      >
        <p className='-mr-2 h-12 font-text text-row'>Reaches past its area</p>
      </ScrollArea>
    </div>
    <div data-sample='fades-sideways'>
      <ScrollArea sideways label='Wide line'>
        <p className='w-500 py-4 font-text text-row'>{SHOPS.join(', ')}</p>
      </ScrollArea>
    </div>
    <div data-sample='fades-code'>
      <CodeBlock label='Long command' code={SHOPS.join(' && ')} />
    </div>
  </div>
);
