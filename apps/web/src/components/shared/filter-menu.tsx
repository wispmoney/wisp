import {Check, ChevronLeft, ChevronRight, ListFilter, type LucideIcon} from 'lucide-react';
import * as React from 'react';

import {Button} from '@/components/ui/button';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {Command, CommandInput, CommandList} from '@/components/ui/command';
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverSurface, PopoverTrigger} from '@/components/ui/popover';
import {ScrollArea} from '@/components/ui/scroll-area';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

import {SearchInput} from './search-input';
import {TextAction} from './text-action';

/** One filter, or the order: a row of the menu and the panel that sets it. */
export type FilterMenuItem = {
  key: string;
  /** The row's name, and its panel's title unless `title` gives one. */
  label: string;
  title?: string;
  icon: LucideIcon;
  /** The value in force, shown on the row. */
  summary?: string;
  isSet: boolean;
  onReset: () => void;
  pane: React.ReactNode;
  /** A panel that needs more room than a list of options, such as a calendar. */
  wide?: boolean;
};

export type FilterMenuGroup = {title: string; items: FilterMenuItem[]};

/** A value the search box found: picking it sets or drops that value without opening its panel. */
export type FilterMenuMatch = {
  id: string;
  /** The filter the value belongs to, shown beside it. */
  filter: string;
  label: string;
  lead: React.ReactNode;
  isOn: boolean;
  onPick: () => void;
};

export type FilterMenuSearch = {
  query: string;
  onQueryChange: (query: string) => void;
  matches: FilterMenuMatch[];
};

// As tall as its step needs, up to 560px (a six-week month with its quick ranges) or the room on screen; past that
// its options scroll.
const PANEL =
  'flex max-h-[min(--spacing(140),var(--radix-popover-content-available-height))] flex-col overflow-hidden';
const SHEET = 'max-h-[min(85dvh,--spacing(184))] overflow-hidden p-0';
const SHEET_FOOTER =
  'mt-0 flex-row items-center gap-2 border-t px-4 py-3 pb-[calc(--spacing(3)+env(safe-area-inset-bottom))]';

const paneWidth = (item: Pick<FilterMenuItem, 'wide'>) => (item.wide ? 'w-88' : 'w-72');

/**
 * A panel's options: they alone scroll, in the app's own scrollbar, and the box grows with them up to the panel's
 * height. Rows keep the box's width, so a long value is cut short rather than pushing it wider.
 */
export function FilterPaneScroll({children}: {children: React.ReactNode}) {
  return (
    <ScrollArea
      type='auto'
      className='flex min-h-0 flex-auto flex-col [&_[data-radix-scroll-area-viewport]>div]:block!'
      data-testid='filter-pane-scroll-area'
    >
      <div className='p-2'>{children}</div>
    </ScrollArea>
  );
}

/**
 * A panel of options to choose from. With `search` its box narrows them as cmdk matches them; with `onQueryChange`
 * too, the caller answers what is typed (a list the server searches) and cmdk shows every option given.
 */
export function FilterCommand({
  search,
  query,
  onQueryChange,
  children,
}: {
  search?: string;
  query?: string;
  onQueryChange?: (query: string) => void;
  children: React.ReactNode;
}) {
  return (
    // On a phone each option is a 48px row, a thumb's reach apart, with a box big enough to see at a glance.
    <Command
      shouldFilter={!onQueryChange}
      className='min-h-0 flex-auto rounded-none bg-transparent max-md:**:[[cmdk-item]]:min-h-12 max-md:**:[[cmdk-item]]:gap-3'
    >
      {search && (
        <div className='shrink-0 px-2 pt-2'>
          <CommandInput placeholder={search} value={query} onValueChange={onQueryChange} />
        </div>
      )}
      <FilterPaneScroll>
        <CommandList className='max-h-none overflow-visible'>{children}</CommandList>
      </FilterPaneScroll>
    </Command>
  );
}

function PaneReset({item, className}: {item: FilterMenuItem; className?: string}) {
  if (!item.isSet) return null;
  return (
    <TextAction
      className={className}
      aria-label={`Reset ${item.title ?? item.label}`}
      onClick={item.onReset}
    >
      Reset
    </TextAction>
  );
}

/** One panel as its own box on a desktop: its title, Reset while it holds a value, then its options. */
function PaneSurface({item, testId}: {item: FilterMenuItem; testId?: string}) {
  return (
    <PopoverSurface className={cn(PANEL, paneWidth(item))} data-testid={testId}>
      <div className='flex h-9 shrink-0 items-end justify-between pr-2 pl-4'>
        <h2 className='text-caption font-medium text-muted-foreground'>
          {item.title ?? item.label}
        </h2>
        <PaneReset item={item} className='-mb-1' />
      </div>
      <div className='flex min-h-0 flex-auto flex-col'>{item.pane}</div>
    </PopoverSurface>
  );
}

/** The foot of a phone sheet: Reset for the open panel, and the one button that closes the sheet. */
function SheetFooter({
  item,
  confirmLabel,
  onConfirm,
}: {
  item?: FilterMenuItem;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <DrawerFooter className={SHEET_FOOTER}>
      {item && <PaneReset item={item} />}
      <Button className='flex-1' onClick={onConfirm}>
        {confirmLabel}
      </Button>
    </DrawerFooter>
  );
}

/**
 * One menu for a list's filters and its order. On a desktop the menu stays under its button and a row's panel opens
 * beside it; on a phone it is a bottom sheet that steps into the panel, closed by a button saying what it will show.
 * Filters apply as they are set. The search box finds a value across every filter.
 */
export function FilterMenu({
  label,
  count,
  groups,
  search,
  confirmLabel,
  onOpenChange,
  testId = 'filter-menu',
}: {
  /** Names the button and the phone sheet: "Filter and sort". */
  label: string;
  /** How many filters and orders are in force, shown on the button. */
  count: number;
  groups: FilterMenuGroup[];
  search: FilterMenuSearch;
  /** The phone sheet's closing button: "Show 12 transactions". */
  confirmLabel: string;
  onOpenChange?: (open: boolean) => void;
  testId?: string;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState<string | null>(null);
  const shown = groups.flatMap((group) => group.items).find((item) => item.key === active);
  const finding = search.query.trim().length > 0;
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setActive(null);
    onOpenChange?.(next);
  };

  const trigger = (
    <Button
      variant='ghost'
      size='icon'
      className='relative shrink-0'
      aria-label={count > 0 ? `${label}, ${count} on` : label}
      data-testid={`${testId}-trigger`}
    >
      <ListFilter aria-hidden='true' />
      {count > 0 && (
        <span
          aria-hidden='true'
          className='absolute top-0 right-0 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 numeric text-caption font-semibold text-primary-foreground max-sm:top-1.5 max-sm:right-1.5 pointer-coarse:top-1.5 pointer-coarse:right-1.5'
        >
          {count}
        </span>
      )}
    </Button>
  );

  const list = (
    <>
      <div className='shrink-0 px-2 pt-2'>
        <SearchInput
          value={search.query}
          onValueChange={(query) => {
            search.onQueryChange(query);
            setActive(null);
          }}
          placeholder='Search filters…'
          aria-label='Search filters'
          data-testid={`${testId}-search`}
        />
      </div>
      <ScrollArea
        type='auto'
        className='flex min-h-0 flex-auto flex-col [&_[data-radix-scroll-area-viewport]>div]:block!'
      >
        {finding ? (
          <Matches matches={search.matches} testId={`${testId}-matches`} />
        ) : (
          groups.map((group) => (
            <section key={group.title} className='border-b border-border/60 last:border-b-0'>
              <h3 className='px-4 pt-3 text-caption font-medium text-muted-foreground'>
                {group.title}
              </h3>
              <ul className={cn(CHOICE_LIST, 'grid-cols-1 p-2 pt-1')}>
                {group.items.map((item) => (
                  <li key={item.key}>
                    <button
                      type='button'
                      aria-expanded={isMobile ? undefined : item.key === active}
                      onClick={() => setActive(item.key === active ? null : item.key)}
                      className={cn(CHOICE_ROW, 'flex items-center gap-2.5')}
                    >
                      <item.icon
                        aria-hidden='true'
                        className='size-4 shrink-0 text-muted-foreground'
                      />
                      <span className='shrink-0'>{item.label}</span>
                      <span className='min-w-0 flex-1 truncate text-right text-primary'>
                        {item.summary}
                      </span>
                      <ChevronRight
                        aria-hidden='true'
                        className='size-4 shrink-0 text-muted-foreground'
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </ScrollArea>
    </>
  );

  if (!isMobile) {
    return (
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align='end'
          className='flex w-auto flex-row-reverse items-start gap-1.5 border-0 bg-transparent p-0 shadow-none'
          data-testid={testId}
        >
          <PopoverSurface className={cn(PANEL, 'w-68')} data-testid={`${testId}-list`}>
            {list}
          </PopoverSurface>
          {shown && <PaneSurface item={shown} testId={`${testId}-pane`} />}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Drawer open={open} onOpenChange={handleOpenChange}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent
        data-testid={testId}
        className={SHEET}
        // Focus goes to the sheet, not its search box: focusing a field would raise the phone's keyboard over it.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <DrawerHeader className='flex h-14 shrink-0 flex-row items-center gap-1 border-b p-0 px-2 text-left'>
          {shown ? (
            <>
              <Button
                variant='ghost'
                size='icon'
                aria-label='Back to filters'
                onClick={() => setActive(null)}
              >
                <ChevronLeft aria-hidden='true' />
              </Button>
              <DrawerTitle>{shown.title ?? shown.label}</DrawerTitle>
            </>
          ) : (
            <DrawerTitle className='px-2'>{label}</DrawerTitle>
          )}
        </DrawerHeader>
        {shown ? <div className='flex min-h-0 flex-auto flex-col'>{shown.pane}</div> : list}
        <SheetFooter
          item={shown}
          confirmLabel={confirmLabel}
          onConfirm={() => handleOpenChange(false)}
        />
      </DrawerContent>
    </Drawer>
  );
}

function Matches({matches, testId}: {matches: FilterMenuMatch[]; testId: string}) {
  if (matches.length === 0)
    return <p className='px-4 py-6 text-body-small text-muted-foreground'>No filters found</p>;
  return (
    <ul className={cn(CHOICE_LIST, 'grid-cols-1 p-2')} data-testid={testId}>
      {matches.map((match) => (
        <li key={match.id}>
          <button
            type='button'
            aria-pressed={match.isOn}
            onClick={match.onPick}
            className={cn(CHOICE_ROW, 'flex items-center gap-2.5')}
          >
            {match.lead}
            <span className='min-w-0 flex-1 truncate'>{match.label}</span>
            {match.isOn ? (
              <Check aria-hidden='true' className='size-4 shrink-0 text-primary' />
            ) : (
              <span className='shrink-0 text-caption text-muted-foreground'>{match.filter}</span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * One filter's panel on its own, opened from `children` (its chip): a pop-up under it on a desktop, a bottom sheet on
 * a phone. The panel mounts only while open, so a closed chip loads nothing.
 */
export function FilterPanel({
  item,
  confirmLabel,
  testId = 'filter-menu',
  children,
}: {
  item: FilterMenuItem;
  confirmLabel: string;
  testId?: string;
  children: React.ReactNode;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const shown = {...item, pane: open ? item.pane : null};

  if (!isMobile) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
        <PopoverContent
          align='start'
          className='w-auto border-0 bg-transparent p-0 shadow-none'
          data-testid={testId}
        >
          <PaneSurface item={shown} />
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>{children}</DrawerTrigger>
      <DrawerContent data-testid={testId} className={SHEET}>
        <DrawerHeader className='flex h-14 shrink-0 flex-row items-center border-b p-0 px-4 text-left'>
          <DrawerTitle>{shown.title ?? shown.label}</DrawerTitle>
        </DrawerHeader>
        <div className='flex min-h-0 flex-auto flex-col'>{shown.pane}</div>
        <SheetFooter item={shown} confirmLabel={confirmLabel} onConfirm={() => setOpen(false)} />
      </DrawerContent>
    </Drawer>
  );
}
