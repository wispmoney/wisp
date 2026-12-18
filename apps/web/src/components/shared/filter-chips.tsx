import {type LucideIcon, X} from 'lucide-react';
import {useState} from 'react';

import {Button, buttonVariants} from '@/components/ui/button';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';

import {FilterPanel} from './filter-menu';

export type FilterChip = {
  key: string;
  icon?: LucideIcon;
  label: string;
  full?: string;
  noun?: string;
  panel?: Parameters<typeof FilterPanel>[0]['item'];
  inForce?: boolean;
  onRemove: () => void;
};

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
  onClear: () => void;
  confirmLabel: string;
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
    <ScrollArea className='-mx-1 -mt-1 -mb-3 min-w-0 flex-1 mask-r-from-[calc(100%-2rem)] has-focus-visible:mask-none [&>[data-radix-scroll-area-viewport]]:overscroll-x-contain'>
      {list}
      <ScrollBar orientation='horizontal' />
    </ScrollArea>
  );
}
