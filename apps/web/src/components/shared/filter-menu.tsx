import {Check, ChevronLeft, ChevronRight, ListFilter, type LucideIcon} from 'lucide-react';
import * as React from 'react';

import {Button} from '@/components/ui/button';
import {CHOICE_LIST, SHEET_CHOICE_ROW} from '@/components/ui/choice-list';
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

import {CountBadge} from './count-badge';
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
  /** More matches are on their way, so an empty list is not yet "nothing found". */
  isSearching?: boolean;
};

const PANEL = 'pointer-events-auto flex flex-col overflow-hidden';
// As tall as its step needs, up to 560px or the room on screen; past that its options scroll.
const PANEL_CAP = 'max-h-[min(--spacing(140),var(--radix-popover-content-available-height))]';
const SHEET = 'max-h-[min(85dvh,--spacing(184))] overflow-hidden p-0';
const SHEET_FOOTER =
  'mt-0 flex-row items-center gap-2 border-t px-4 py-3 pb-[calc(--spacing(3)+env(safe-area-inset-bottom))]';

const SCROLL = 'flex min-h-0 flex-auto flex-col [&_[data-radix-scroll-area-viewport]>div]:block!';
const PANE_WIDTH = {wide: 'w-88', narrow: 'w-72'};
const paneWidth = (item: Pick<FilterMenuItem, 'wide'>) =>
  item.wide ? PANE_WIDTH.wide : PANE_WIDTH.narrow;

/**
 * A panel's options: they alone scroll, in the app's own scrollbar, and the box grows with them up to the panel's
 * height. Rows keep the box's width, so a long value is cut short rather than pushing it wider.
 */
export function FilterPaneScroll({children}: {children: React.ReactNode}) {
  return (
    <ScrollArea type='auto' className={SCROLL} data-testid='filter-pane-scroll-area'>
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
    <Command
      shouldFilter={!onQueryChange}
      className='min-h-0 flex-auto rounded-none bg-transparent max-md:**:[[cmdk-item]]:min-h-12 max-md:**:[[cmdk-item]]:gap-3'
    >
      {search && <CommandInput placeholder={search} value={query} onValueChange={onQueryChange} />}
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

function PaneSurface({
  item,
  testId,
  className,
}: {
  item: FilterMenuItem;
  testId?: string;
  className?: string;
}) {
  return (
    <PopoverSurface className={cn(PANEL, paneWidth(item), className)} data-testid={testId}>
      <div className='flex shrink-0 items-start justify-between px-4 pt-3.5 pb-1'>
        <h2 className='text-caption font-medium text-muted-foreground'>
          {item.title ?? item.label}
        </h2>
        {/* The button's box overhangs the header, so its text sits on the title's line, inset as the title is. */}
        <PaneReset item={item} className='-my-2 -mr-2' />
      </div>
      <div className='flex min-h-0 flex-auto flex-col'>{item.pane}</div>
    </PopoverSurface>
  );
}

function FilterOverlay({
  open,
  onOpenChange,
  trigger,
  align,
  testId,
  surfaces,
  sheetHeader,
  sheetBody,
  sheetItem,
  confirmLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactNode;
  align: 'start' | 'end';
  testId: string;
  surfaces: React.ReactNode;
  sheetHeader: React.ReactNode;
  sheetBody: React.ReactNode;
  /** The panel the sheet shows, whose Reset sits in its foot. */
  sheetItem?: FilterMenuItem;
  confirmLabel: string;
}) {
  const isMobile = useIsMobile();

  if (!isMobile) {
    return (
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align={align}
          // Only its panels take the pointer: a press on the room kept beside them lands on the page, and closes it.
          className='pointer-events-none flex w-auto flex-row-reverse items-start gap-1.5 border-0 bg-transparent p-0 shadow-none'
          data-testid={testId}
          // A touch screen keeps its keyboard closed until a search box is tapped.
          onOpenAutoFocus={(event) => {
            if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
          }}
        >
          {surfaces}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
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
          {sheetHeader}
        </DrawerHeader>
        {sheetBody}
        <DrawerFooter className={SHEET_FOOTER}>
          {sheetItem && <PaneReset item={sheetItem} />}
          <Button className='flex-1' onClick={() => onOpenChange(false)}>
            {confirmLabel}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function MenuRow({
  item,
  expanded,
  onClick,
}: {
  item: FilterMenuItem;
  expanded: boolean | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type='button'
      aria-expanded={expanded}
      onClick={onClick}
      className={cn(SHEET_CHOICE_ROW, 'flex items-center gap-2.5')}
    >
      <item.icon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
      <span className='shrink-0'>{item.label}</span>
      <span className='min-w-0 flex-1 truncate text-right text-primary'>{item.summary}</span>
      <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
    </button>
  );
}

/**
 * One menu for a list's filters and its order. On a desktop the menu stays under its button and a row's panel opens
 * beside it; on a phone it is a bottom sheet that steps into the panel, closed by a button saying what it will show.
 * Filters apply as they are set. The search box finds a value across every filter, and a filter by the start of its
 * name.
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
  const items = groups.flatMap((group) => group.items);
  const shown = items.find((item) => item.key === active);
  const needle = search.query.trim().toLowerCase();
  const named = needle
    ? items.filter((item) => (item.title ?? item.label).toLowerCase().startsWith(needle))
    : [];
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setActive(null);
    onOpenChange?.(next);
  };
  const row = (item: FilterMenuItem) => (
    <li key={item.key}>
      <MenuRow
        item={item}
        expanded={isMobile ? undefined : item.key === active}
        onClick={() => setActive(item.key === active ? null : item.key)}
      />
    </li>
  );

  const found = () => {
    if (named.length === 0 && search.matches.length === 0)
      return (
        <p role='status' className='px-4 py-6 text-body-small text-muted-foreground'>
          {search.isSearching ? 'Searching…' : 'No filters found'}
        </p>
      );
    return (
      <ul className={cn(CHOICE_LIST, 'grid-cols-1 p-2')} data-testid={`${testId}-matches`}>
        {named.map(row)}
        {search.matches.map((match) => (
          <li key={match.id}>
            <button
              type='button'
              aria-pressed={match.isOn}
              onClick={match.onPick}
              className={cn(SHEET_CHOICE_ROW, 'flex items-center gap-2.5')}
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
  };

  const list = (
    <>
      <SearchInput
        variant='panel'
        value={search.query}
        onValueChange={(query) => {
          search.onQueryChange(query);
          setActive(null);
        }}
        placeholder='Search filters…'
        aria-label='Search filters'
        data-testid={`${testId}-search`}
      />
      <ScrollArea type='auto' className={SCROLL}>
        {needle
          ? found()
          : groups.map((group) => (
              <section key={group.title} className='border-b border-border/60 last:border-b-0'>
                <h3 className='px-4 pt-3 text-caption font-medium text-muted-foreground'>
                  {group.title}
                </h3>
                <ul className={cn(CHOICE_LIST, 'grid-cols-1 p-2 pt-1')}>{group.items.map(row)}</ul>
              </section>
            ))}
      </ScrollArea>
    </>
  );

  return (
    <FilterOverlay
      open={open}
      onOpenChange={handleOpenChange}
      align='end'
      testId={testId}
      confirmLabel={confirmLabel}
      trigger={
        <Button
          variant='ghost'
          size='icon'
          className='relative shrink-0'
          aria-label={count > 0 ? `${label}, ${count} on` : label}
          data-testid={`${testId}-trigger`}
        >
          <ListFilter aria-hidden='true' />
          {count > 0 && (
            <CountBadge
              count={count}
              className='absolute top-0 right-0 max-sm:top-1 max-sm:right-1 pointer-coarse:top-1 pointer-coarse:right-1'
            />
          )}
        </Button>
      }
      surfaces={
        <>
          <PopoverSurface className={cn(PANEL, PANEL_CAP, 'w-84')} data-testid={`${testId}-list`}>
            {list}
          </PopoverSurface>
          {/*
           * A panel's place, kept while none is open: the pop-up never changes size, so opening one cannot move the
           * menu (a pop-up that grows is placed again, and lands a fraction of a pixel off on a scaled display). It
           * takes the menu's height and adds none, so the panel in it is never taller than the menu.
           */}
          <div className={cn('relative shrink-0 self-stretch', PANE_WIDTH.wide)}>
            {shown && (
              <PaneSurface
                item={shown}
                testId={`${testId}-pane`}
                className='absolute top-0 right-0 max-h-full'
              />
            )}
          </div>
        </>
      }
      sheetHeader={
        shown ? (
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
        )
      }
      sheetBody={shown ? <div className='flex min-h-0 flex-auto flex-col'>{shown.pane}</div> : list}
      sheetItem={shown}
    />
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
  onOpenChange,
  children,
}: {
  item: FilterMenuItem;
  confirmLabel: string;
  testId?: string;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const shown = {...item, pane: open ? item.pane : null};
  return (
    <FilterOverlay
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
      }}
      trigger={children}
      align='start'
      testId={testId}
      confirmLabel={confirmLabel}
      surfaces={<PaneSurface item={shown} className={PANEL_CAP} />}
      sheetHeader={<DrawerTitle className='px-2'>{shown.title ?? shown.label}</DrawerTitle>}
      sheetBody={<div className='flex min-h-0 flex-auto flex-col'>{shown.pane}</div>}
      sheetItem={shown}
    />
  );
}
