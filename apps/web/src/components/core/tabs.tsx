import {Tabs as BaseTabs} from '@base-ui/react/tabs';
import {CircleAlert} from 'lucide-react';
import {type FocusEvent, type ReactNode, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {EdgeFades} from './edge-fades';

type TabsProps = {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  wraps?: boolean;
  items: ({value: string; label: string; alert?: string; spokenLabel?: string} & {
    [data: `data-${string}`]: string;
  })[];
  children?: ReactNode;
};

export const Tabs = (props: TabsProps) => <TabRow {...props} />;

function TabRow({
  label,
  value,
  onValueChange,
  wraps,
  scrolls,
  items,
  children,
}: TabsProps & {scrolls?: boolean}) {
  const pairsUp = !wraps && !scrolls && items.length === 4;
  return (
    <BaseTabs.Root
      value={value}
      onValueChange={(next: string) => onValueChange(next)}
      className={cn(pairsUp && '@container', scrolls && 'w-max min-w-full')}
    >
      <BaseTabs.List
        aria-label={label}
        className={cn(
          'relative isolate grid rounded-tabs bg-surface p-0.75 font-text',
          wraps
            ? 'grid-cols-[repeat(auto-fit,minmax(var(--container-tab),1fr))] pointer-coarse:gap-y-control-gap'
            : 'grid-flow-col',
          !wraps && (scrolls ? 'auto-cols-auto *:px-3.5' : 'auto-cols-[1fr]'),
          pairsUp &&
            '@max-four-tabs:grid-flow-row @max-four-tabs:grid-cols-2 pointer-coarse:gap-y-control-gap',
        )}
      >
        {items.map(({value: tab, label: name, alert, spokenLabel, ...data}) => (
          <BaseTabs.Tab
            key={tab}
            value={tab}
            aria-label={alert ? `${name}, ${alert}` : spokenLabel}
            {...data}
            className='hit-area min-h-control press rounded-segment px-0.5 text-center text-segment text-balance text-ink-quiet transition-[color,scale,opacity] duration-press focus-inside hover:text-ink-soft data-active:text-ink'
          >
            <span className='relative'>
              {alert && (
                <CircleAlert
                  aria-hidden
                  className='absolute inset-y-0 right-full my-auto mr-1 size-4 icon-stroke text-attention'
                />
              )}
              {name}
            </span>
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator className='absolute top-0 left-0 -z-1 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) translate-y-(--active-tab-top) rounded-segment bg-paper shadow-tab transition-[translate,width] duration-change ease-settle forced-colors:border forced-colors:border-forced-edge' />
      </BaseTabs.List>
      {children}
    </BaseTabs.Root>
  );
}

const showFocused = ({target}: FocusEvent<HTMLElement>) => {
  if (target.matches(':focus-visible'))
    target.scrollIntoView({block: 'nearest', inline: 'nearest'});
};

export function TabStrip(props: Omit<TabsProps, 'wraps' | 'children'>) {
  const strip = useRef<HTMLDivElement>(null);
  const {value, items} = props;
  useLayoutEffect(() => {
    const area = strip.current!;
    const chosen = area.querySelector('[role=tab][aria-selected=true]');
    if (!chosen) return;
    const [tab, room] = [chosen, area].map((one) => one.getBoundingClientRect());
    area.scrollLeft += tab.left + tab.width / 2 - (room.left + room.width / 2);
  }, [value, items.length]);
  return (
    <div className='relative isolate max-wide:-mx-edge pointer-coarse:-my-1'>
      <div
        ref={strip}
        onFocus={showFocused}
        className='scroll-px-fade-room [scrollbar-width:none] overflow-x-auto overscroll-x-contain max-wide:px-edge pointer-coarse:py-1'
      >
        <TabRow scrolls {...props} />
      </div>
      <EdgeFades scroller={strip} />
    </div>
  );
}

export const TabsBone = () => (
  <div aria-hidden className='rounded-tabs bg-surface p-0.75'>
    <div className='min-h-control' />
  </div>
);

export function TabPanel({
  value,
  tabIndex,
  children,
}: {
  value: string;
  tabIndex?: -1;
  children: ReactNode;
}) {
  return (
    <BaseTabs.Panel
      value={value}
      {...(tabIndex && {tabIndex})}
      className='-mx-hit-side rounded-focus px-hit-side focus-ring focus-inside'
    >
      {children}
    </BaseTabs.Panel>
  );
}
