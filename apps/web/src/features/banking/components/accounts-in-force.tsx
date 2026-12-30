import {type ReactNode, createContext, use, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import {ChipLine} from '@/components/core/chip-line';
import {FilterChip} from '@/components/core/filter-chip';
import {useIsOutline} from '@/components/shared/use-outline';
import type {Opener} from '@/hooks/use-opener';

import {useAccountsLabel} from '../api/use-accounts-label';
import {CHOSEN_ACCOUNTS, useScopeTo} from '../hooks/use-scope-to';
import type {ChipLabel} from '../utils/filter-label';
import {AccountsChoice} from './accounts-choice';

const nothing = () => undefined;

function movingChip() {
  const element = document.createElement('div');
  let focused: HTMLElement | null = null;
  return {
    element,
    standIn: (place: HTMLElement) => {
      place.append(element);
      focused?.focus({preventScroll: true});
      focused = null;
      return () => {
        focused = element.querySelector<HTMLElement>(':focus');
      };
    },
  };
}

const ChipInForce = createContext<ReturnType<typeof movingChip> | null>(null);

export function AccountsInForce({
  part,
  chosen,
  allFocus,
  children,
}: {
  part: string;
  chosen: string[] | undefined;
  allFocus: Opener;
  children: ReactNode;
}) {
  const [chip] = useState(movingChip);
  const scopeTo = useScopeTo(part);
  const labelOf = useAccountsLabel();
  return (
    <ChipInForce value={chip}>
      {children}
      <AccountsChoice
        chosen={chosen}
        onChoose={(next) => scopeTo(next, next ? undefined : {to: allFocus})}
      >
        {(open) =>
          chosen &&
          createPortal(
            <div data-opener-part={part}>
              <AccountsChip
                {...labelOf(chosen)}
                openerName={CHOSEN_ACCOUNTS}
                onEdit={open}
                onRemove={() => scopeTo(undefined, {to: allFocus})}
              />
            </div>,
            chip.element,
          )
        }
      </AccountsChoice>
    </ChipInForce>
  );
}

export function ChipPlace() {
  const chip = use(ChipInForce);
  const isOutline = useIsOutline();
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!isOutline) return chip?.standIn(place.current!);
  }, [chip, isOutline]);
  return <div ref={place} />;
}

export function AccountsChip({
  label,
  full,
  openerName,
  onEdit = nothing,
  onRemove = nothing,
}: ChipLabel & {
  openerName?: string;
  onEdit?: (opener: HTMLElement) => void;
  onRemove?: () => void;
}) {
  const chips = useRef<HTMLDivElement>(null);
  return (
    <div
      data-stands
      role='group'
      aria-label='Filters in force'
      className='flex min-h-control items-center'
    >
      <ChipLine settings={{accounts: full}} chipsRef={chips}>
        <FilterChip
          label={label}
          spoken={full}
          name='account'
          openerName={openerName}
          onEdit={({currentTarget}) => onEdit(currentTarget)}
          onRemove={onRemove}
        />
      </ChipLine>
    </div>
  );
}
