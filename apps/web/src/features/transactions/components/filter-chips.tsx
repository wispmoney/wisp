import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {ChipLine} from '@/components/core/chip-line';
import {FilterChip} from '@/components/core/filter-chip';

import {type Chip, NAMES} from '../utils/chips';
import {FACETS, type Facet} from '../utils/facets';

const NAMED: Chip['key'][] = ['merchantGroup', 'categories', 'bankAccountIds', 'tagIds'];

const facetOf = (key: Chip['key']): Facet | undefined =>
  key in FACETS ? (key as Facet) : undefined;

export function FilterChips({
  chips,
  settings,
  onEdit,
  onSort,
  onRemove,
  onClear,
  fallbackFocus,
}: {
  chips: Chip[];
  settings: Record<string, string>;
  onEdit: (facet: Facet, opener: HTMLElement) => void;
  onSort: (opener: HTMLElement) => void;
  onRemove: (key: Chip['key']) => Promise<void>;
  onClear: () => void;
  fallbackFocus: () => void;
}) {
  const editOf = (key: Chip['key']) => {
    if (key === 'sort') return onSort;
    const facet = facetOf(key);
    return facet && ((opener: HTMLElement) => onEdit(facet, opener));
  };
  const list = useRef<HTMLDivElement>(null);
  if (chips.length === 0) return null;
  const focusAfterRemoving = (index: number) => {
    requestAnimationFrame(() => {
      const chipsLeft = list.current?.querySelectorAll<HTMLElement>('[data-filter-chip]');
      const next = chipsLeft?.[Math.min(index, chipsLeft.length - 1)]?.querySelector('button');
      if (next) next.focus({preventScroll: true});
      else fallbackFocus();
    });
  };
  return (
    <div
      role='group'
      aria-label='Filters in force'
      data-testid='bank-transaction-filter-chips'
      className='flex items-start gap-x-3 pt-2'
    >
      <ChipLine settings={settings} chipsRef={list}>
        {chips.map((chip, index) => {
          const facet = facetOf(chip.key);
          const edit = editOf(chip.key);
          const name = facet
            ? FACETS[facet].title.toLowerCase()
            : (chip.name ?? NAMES[chip.key] ?? 'filter');
          return (
            <FilterChip
              key={chip.key}
              data-testid={`filter-chip-${chip.key}`}
              label={chip.label}
              spoken={chip.full}
              name={name}
              isWaiting={chip.isWaiting}
              onEdit={edit && ((event) => edit(event.currentTarget))}
              isWhole={!NAMED.includes(chip.key)}
              onRemove={() => void onRemove(chip.key).then(() => focusAfterRemoving(index))}
            />
          );
        })}
      </ChipLine>
      {chips.length > 1 && (
        <div className='flex h-chip-text items-center text-chip'>
          <Button variant='text' onClick={onClear}>
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
}
