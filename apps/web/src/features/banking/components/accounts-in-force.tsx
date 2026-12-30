import {type ComponentProps, type ReactNode, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import {ChipLine} from '@/components/core/chip-line';
import {FilterChip} from '@/components/core/filter-chip';
import {PartPlace} from '@/components/shared/part-place';
import {useIsOutline} from '@/components/shared/use-outline';
import {type Opener, openerElement} from '@/hooks/use-opener';
import {movingPart} from '@/utils/moving-part';

import {useAccountsLabel} from '../api/use-accounts-label';
import {useReportAccounts} from '../api/use-report-accounts';
import {AccountsInForceContext, useAccountsInForce} from '../hooks/use-accounts-in-force';
import {CHOSEN_ACCOUNTS, useScopeTo} from '../hooks/use-scope-to';
import type {ChipLabel} from '../utils/filter-label';
import {AccountChooser} from './account-chooser';

const nothing = () => undefined;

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
  const [chip] = useState(movingPart);
  const [opened, setOpened] = useState<{element: HTMLElement; opener: Opener}>();
  const [isOpen, setIsOpen] = useState(false);
  const scopeTo = useScopeTo(part);
  const labelOf = useAccountsLabel();
  const chipOpener = {part, name: CHOSEN_ACCOUNTS};
  const openChooser = (element: HTMLElement, opener: Opener) => {
    setOpened({element, opener});
    setIsOpen(true);
  };
  return (
    <AccountsInForceContext value={{chosen, chip, openChooser}}>
      {children}
      {chosen &&
        createPortal(
          <div data-opener-part={part}>
            <AccountsChip
              {...labelOf(chosen)}
              openerName={CHOSEN_ACCOUNTS}
              onEdit={(element) => openChooser(element, chipOpener)}
              onRemove={() => scopeTo(undefined, {to: allFocus})}
            />
          </div>,
          chip.element,
        )}
      {opened && (
        <PageChooser
          open={isOpen}
          opener={() =>
            opened.element.isConnected ? opened.element : (openerElement(allFocus) ?? null)
          }
          startsAtOpener={opened.opener.name === CHOSEN_ACCOUNTS}
          onClose={() => setIsOpen(false)}
          value={chosen}
          onChoose={(next) =>
            scopeTo(next, {from: opened.opener, to: next ? opened.opener : allFocus})
          }
        />
      )}
    </AccountsInForceContext>
  );
}

function PageChooser(props: Omit<ComponentProps<typeof AccountChooser>, 'accounts' | 'failure'>) {
  const {accounts, failure} = useReportAccounts();
  return <AccountChooser accounts={accounts} failure={failure} {...props} />;
}

export function ChipPlace() {
  const {chip} = useAccountsInForce();
  return !useIsOutline() && <PartPlace part={chip} />;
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
