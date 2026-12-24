import {Tabs as BaseTabs} from '@base-ui/react/tabs';
import type {ReactNode} from 'react';

type TabsProps = {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  items: ({value: string; label: string} & {[data: `data-${string}`]: string})[];
  children?: ReactNode;
};

export function Tabs({label, value, onValueChange, items, children}: TabsProps) {
  return (
    <BaseTabs.Root value={value} onValueChange={(next: string) => onValueChange(next)}>
      <BaseTabs.List
        aria-label={label}
        className='relative isolate grid auto-cols-fr grid-flow-col rounded-tabs bg-surface p-0.75 font-text'
      >
        {items.map(({value: tab, label: name, ...data}) => (
          <BaseTabs.Tab
            key={tab}
            value={tab}
            {...data}
            className='hit-area min-h-control press cursor-pointer rounded-segment px-2 text-center text-segment text-balance text-ink-quiet transition-[color,scale,opacity] duration-press focus-inside hover:text-ink-soft data-active:text-ink'
          >
            {name}
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator className='absolute top-0.75 bottom-0.75 left-0 -z-1 w-(--active-tab-width) translate-x-(--active-tab-left) rounded-segment bg-paper shadow-tab transition-[translate,width] duration-change ease-settle forced-colors:border forced-colors:border-forced-edge' />
      </BaseTabs.List>
      {children}
    </BaseTabs.Root>
  );
}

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
