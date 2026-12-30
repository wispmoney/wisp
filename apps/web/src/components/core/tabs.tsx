import {Tabs as BaseTabs} from '@base-ui/react/tabs';
import {CircleAlert} from 'lucide-react';
import {type FocusEvent, type ReactNode, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {EdgeFades} from './edge-fades';

type TabsProps = {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  items: ({value: string; label: string; alert?: string; spokenLabel?: string} & {
    [data: `data-${string}`]: string;
  })[];
  canAlert?: boolean;
  children?: ReactNode;
};

export const Tabs = (props: TabsProps) => <TabRow {...props} />;

function TabRow({
  label,
  value,
  onValueChange,
  canAlert = false,
  scrolls,
  items,
  children,
}: TabsProps & {scrolls?: boolean}) {
  return (
    <BaseTabs.Root
      value={value}
      onValueChange={(next: string) => onValueChange(next)}
      className={cn(scrolls && 'w-max pr-px')}
    >
      <BaseTabs.List
        aria-label={label}
        className={cn(
          'relative isolate -mx-segment-side flex w-fit gap-y-0.5 font-text pointer-coarse:my-[calc(var(--spacing-segment-gap)/2)] pointer-coarse:gap-y-segment-gap',
          canAlert
            ? 'gap-x-[calc(var(--spacing-tab-sign-gap)+var(--spacing-tab-sign)-var(--spacing-segment-side)+--spacing(2))]'
            : 'gap-x-0.5',
          !scrolls && 'flex-wrap',
        )}
      >
        {items.map(({value: tab, label: name, alert, spokenLabel, ...data}) => (
          <BaseTabs.Tab
            key={tab}
            value={tab}
            aria-label={alert ? `${name}, ${alert}` : spokenLabel}
            {...data}
            className='hit-area min-h-segment min-w-touch press rounded-segment px-segment-side text-segment whitespace-nowrap text-ink-quiet transition-[color,scale,opacity] duration-press focus-inside hover:text-ink-soft data-active:text-ink'
          >
            <span>
              {name}
              {alert && (
                <CircleAlert
                  aria-hidden
                  className='icon-level -mr-[calc(var(--spacing-tab-sign-gap)+var(--spacing-tab-sign))] ml-tab-sign-gap size-tab-sign icon-stroke text-attention'
                />
              )}
            </span>
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator
          data-tab-pill=''
          className='absolute top-0 left-0 -z-1 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) translate-y-(--active-tab-top) rounded-segment bg-label-ground transition-[translate,width] duration-change ease-settle forced-colors:border forced-colors:border-forced-edge'
        />
      </BaseTabs.List>
      {children}
    </BaseTabs.Root>
  );
}

const showFocused = ({target}: FocusEvent<HTMLElement>) => {
  if (target.matches(':focus-visible'))
    target.scrollIntoView({block: 'nearest', inline: 'nearest'});
};

export function TabStrip(props: Omit<TabsProps, 'children'>) {
  const strip = useRef<HTMLDivElement>(null);
  const {value, items} = props;
  useLayoutEffect(() => {
    const area = strip.current!;
    const chosen = area.querySelector('[role=tab][aria-selected=true]');
    if (!chosen) return;
    const tab = chosen.getBoundingClientRect();
    const room = area.getBoundingClientRect();
    area.scrollLeft += tab.left + tab.width / 2 - (room.left + room.width / 2);
  }, [value, items.length]);
  return (
    <div className='relative isolate max-wide:-mx-edge wide:-mx-segment-side'>
      <div
        ref={strip}
        onFocus={showFocused}
        className='scroll-px-fade-room [scrollbar-width:none] overflow-x-auto overscroll-x-contain max-wide:px-edge wide:px-segment-side'
      >
        <TabRow scrolls {...props} />
      </div>
      <EdgeFades scroller={strip} />
    </div>
  );
}

export const TabsBone = () => (
  <div
    aria-hidden
    className='h-segment-line w-48 max-w-full rounded-segment bg-surface pointer-coarse:my-[calc(var(--spacing-segment-gap)/2)]'
  />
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
