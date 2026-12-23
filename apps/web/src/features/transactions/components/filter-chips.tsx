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
  onRemove,
  onClear,
  fallbackFocus,
}: {
  chips: Chip[];
  onEdit: (facet: Facet, opener: HTMLElement) => void;
  onRemove: (key: Chip['key']) => Promise<void>;
  onClear: () => Promise<void>;
  fallbackFocus: () => void;
}) {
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
        const name = facet ? FACETS[facet].title.toLowerCase() : (NAMES[chip.key] ?? 'filter');
        return (
          <FilterChip
            key={chip.key}
            data-testid={`filter-chip-${chip.key}`}
            label={chip.label}
            spoken={chip.full}
            name={name}
            onEdit={facet ? (event) => onEdit(facet, event.currentTarget) : undefined}
            onRemove={() => void onRemove(chip.key).then(() => focusAfterRemoving(index))}
          />
        );
      })}
      {chips.length > 1 && (
        <Button
          variant='text'
          onClick={() => void onClear().then(() => requestAnimationFrame(fallbackFocus))}
        >
          Clear all
        </Button>
      )}
    </div>
  );
}
