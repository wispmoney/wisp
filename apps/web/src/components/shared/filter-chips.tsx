import {type LucideIcon, X} from 'lucide-react';
import {useState} from 'react';

import {Button, buttonVariants} from '@/components/ui/button';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';

import {FilterPanel} from './filter-menu';

/** One filter in force, or an order other than the list's own. */
export type FilterChip = {
  /** One per filter, whatever its value: the chip keeps its place, and its open panel, while the value changes. */
  key: string;
  icon?: LucideIcon;
  /** What the chip shows: its value, or the first of several and how many more ("Groceries +2"). */
  label: string;
  /** Every value, for the tooltip and the buttons' names; the label unless given. */
  full?: string;
  /** What the buttons' names call it ("Remove filter: Groceries"): `filter` unless given. */
  noun?: string;
  /** The panel that edits it; a chip without one can only be removed. */
  panel?: Parameters<typeof FilterPanel>[0]['item'];
  /**
   * False for a filter with nothing set, whose chip shows only while its panel is open: a filter emptied from its
   * chip keeps the panel under the hand, and the chip goes when the panel closes.
   */
  inForce?: boolean;
  onRemove: () => void;
};

/**
 * What narrows or orders a list, as chips: the value opens that filter's panel, the × removes it. A chip without a
 * panel shows its value as plain text. Unless `wrap`, they
 * keep one line that scrolls sideways: ten filters never push the rows off a phone's screen, and a list that narrows
 * never rewraps them and moves the rows under them. A chip cut short shows every value on hover.
 */
export function FilterChips({
  'aria-label': ariaLabel,
  chips,
  onClear,
  confirmLabel,
  wrap = false,
  testId = 'filter-chips',
  panelTestId,
}: {
  'aria-label': string;
  chips: FilterChip[];
  /** Removes every chip; offered once there are two. */
  onClear: () => void;
  /** The closing button of a chip's panel on a phone (see `FilterPanel`). */
  confirmLabel: string;
  /** Wrapped onto as many lines as they need, where the list never narrows under them. */
  wrap?: boolean;
  testId?: string;
  panelTestId?: string;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const shown = chips.filter(({key, inForce = true}) => inForce || key === openKey);
  if (shown.length === 0) return null;

  const list = (
    <ul
      aria-label={ariaLabel}
      className={
        wrap
          ? 'flex min-w-0 flex-1 flex-wrap items-center gap-2'
          : 'flex w-max items-center gap-2 px-1 pt-1 pr-8 pb-3'
      }
      data-testid={testId}
    >
      {shown.map(
        ({
          key,
          icon: Icon,
          label,
          full = label,
          noun = 'filter',
          panel,
          inForce = true,
          onRemove,
        }) => {
          const value = (
            <>
              {Icon && <Icon aria-hidden='true' className='text-muted-foreground' />}
              <span className='truncate'>{label}</span>
            </>
          );
          return (
            <li
              key={key}
              title={full}
              className='flex max-w-72 min-w-0 shrink-0 items-center rounded-md bg-muted'
            >
              {panel ? (
                <FilterPanel
                  item={panel}
                  confirmLabel={confirmLabel}
                  testId={panelTestId}
                  onOpenChange={(open) =>
                    setOpenKey((current) => {
                      if (open) return key;
                      return current === key ? null : current;
                    })
                  }
                >
                  <Button variant='ghost' size='chip' aria-label={`Change ${noun}: ${full}`}>
                    {value}
                  </Button>
                </FilterPanel>
              ) : (
                // The value button's box without its hover or press, so it doesn't pass for one.
                <span
                  className={buttonVariants({
                    variant: 'ghost',
                    size: 'chip',
                    className: 'pointer-events-none',
                  })}
                >
                  {value}
                </span>
              )}
              {inForce && (
                <Button
                  variant='quiet'
                  size='chipRemove'
                  aria-label={`Remove ${noun}: ${full}`}
                  onClick={onRemove}
                >
                  <X aria-hidden='true' />
                </Button>
              )}
            </li>
          );
        },
      )}
      {shown.filter(({inForce = true}) => inForce).length > 1 && (
        <li className='shrink-0'>
          <Button variant='quiet' onClick={onClear}>
            Clear
          </Button>
        </li>
      )}
    </ul>
  );

  if (wrap) return list;
  return (
    // The padding keeps focus outlines whole and the overlay scrollbar off the chips.
    <ScrollArea className='-mx-1 -mt-1 -mb-3 min-w-0 flex-1 mask-r-from-[calc(100%-2rem)] has-focus-visible:mask-none [&>[data-radix-scroll-area-viewport]]:overscroll-x-contain'>
      {list}
      <ScrollBar orientation='horizontal' />
    </ScrollArea>
  );
}
