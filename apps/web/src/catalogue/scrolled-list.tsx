import {useLayoutEffect, useRef} from 'react';

import {GroupHeading} from '@/components/core/group-heading';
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
