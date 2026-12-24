import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {FilterChip} from '@/components/core/filter-chip';

import {type Chip, NAMES} from '../utils/chips';
import {FACETS, type Facet} from '../utils/facets';

const facetOf = (key: Chip['key']): Facet | undefined =>
  key in FACETS ? (key as Facet) : undefined;

export function FilterChips({
  chips,
  onEdit,
  onSort,
  onRemove,
  onClear,
  fallbackFocus,
}: {
  chips: Chip[];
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
      ref={list}
      role='group'
      aria-label='Filters in force'
      data-testid='bank-transaction-filter-chips'
      className='flex flex-wrap items-center gap-x-1.5 gap-y-1 pt-2'
    >
      {chips.map((chip, index) => {
        const facet = facetOf(chip.key);
        const edit = editOf(chip.key);
        const name = facet ? FACETS[facet].title.toLowerCase() : (NAMES[chip.key] ?? 'filter');
        return (
          <FilterChip
            key={chip.key}
            data-testid={`filter-chip-${chip.key}`}
            label={chip.label}
            spoken={chip.full}
            name={name}
            onEdit={edit && ((event) => edit(event.currentTarget))}
            onRemove={() => void onRemove(chip.key).then(() => focusAfterRemoving(index))}
          />
        );
      })}
      {chips.length > 1 && (
        <Button variant='text' onClick={onClear}>
          Clear all
        </Button>
      )}
    </div>
  );
}
