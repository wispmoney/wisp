import {
  BANK_ACCOUNT_BANK_NAME_MAX_LENGTH,
  type BankAccount,
  type BankConnection,
  bankNameKey,
} from '@wisp/contracts';
import {Check, Plus} from 'lucide-react';
import {useState} from 'react';
import {toast} from 'sonner';

import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {PickerSaving, PickerTrigger, SavingAnnouncement} from '@/components/shared/picker-trigger';
import {PROPERTY_FIELD, PropertyRow} from '@/components/shared/property-list';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {ScrollArea} from '@/components/ui/scroll-area';
import {BankLogo} from '@/features/banking/components/bank-logo';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useHasRail} from '@/hooks/use-has-rail';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {useUpdateBankAccount} from '../api/use-bank-account-settings';
import {type BankArtworkLookup, useBankArtwork} from '../api/use-bank-artwork';

const APPLIES_TO_IMPORTS = 'Files you import into this account later need to come from this bank.';

/**
 * An imported account's Bank row: the owner's banks under a search box that also takes a new name. The choice becomes
 * the account's bank everywhere, its later imports included.
 */
export function AccountBankPicker({
  account,
  connection,
  banks,
}: {
  account: BankAccount;
  connection: BankConnection;
  banks: string[];
}) {
  const [open, setOpen] = useState(false);
  // Each opening starts from an empty search, also one made while the last is still animating closed.
  const [opening, setOpening] = useState(0);
  const openChange = (next: boolean) => {
    if (next) setOpening((count) => count + 1);
    setOpen(next);
  };
  const {updateBankAccount, isPending, variables} = useUpdateBankAccount();
  const saving = isPending && variables?.bankName !== undefined;
  const shown = saving ? variables.bankName! : account.bankName;
  const sheet = !useHasRail();
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => setOpen(false));
  const id = `account-${account.id}-bank`;
  const artwork = useBankArtwork([...banks, shown]);

  const pick = async (bankName: string) => {
    setOpen(false);
    if (account.bankName && bankNameKey(bankName) === bankNameKey(account.bankName)) return;
    try {
      await updateBankAccount({connectionId: connection.id, accountId: account.id, bankName});
    } catch (error) {
      if (!wasToasted(error))
        toast.error("Couldn't change the bank. Try again.", {
          id: `account-bank-failed-${account.id}`,
        });
    }
  };

  const value = () => {
    if (saving) return <PickerSaving />;
    if (!shown) return <span className='truncate text-muted-foreground'>Choose a bank</span>;
    return (
      <span className='flex min-w-0 items-center gap-2'>
        <BankChoiceLogo name={shown} artwork={artwork} className='size-5' />
        <span className='truncate'>{shown}</span>
      </span>
    );
  };
  const trigger = (
    <PickerTrigger
      id={id}
      variant='quiet'
      aria-expanded={open}
      aria-label='Bank'
      busy={saving}
      data-testid='account-bank-picker'
      className='max-sm:h-11 pointer-coarse:h-11'
    >
      {value()}
    </PickerTrigger>
  );
  const choices = (
    <BankChoices
      key={opening}
      banks={banks}
      selected={account.bankName}
      artwork={artwork}
      onPick={(name) => void pick(name)}
      sheet={sheet}
    />
  );

  return (
    <PropertyRow label='Bank' htmlFor={id}>
      <SavingAnnouncement saving={saving} />
      <div className={PROPERTY_FIELD}>
        {sheet ? (
          <Drawer open={open} onOpenChange={openChange}>
            <DrawerTrigger asChild>{trigger}</DrawerTrigger>
            <PickerSheetContent
              ref={escapeRef}
              onEscapeKeyDown={escapeToTopmost}
              data-testid='account-bank-sheet'
              title='Bank'
              description='Choose the bank this account is held at, or type its name'
            >
              <div className='flex h-[78dvh] min-h-0 flex-col'>{choices}</div>
            </PickerSheetContent>
          </Drawer>
        ) : (
          <Popover open={open} onOpenChange={openChange}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent
              align='start'
              className='w-(--radix-popover-trigger-width) min-w-64 p-0'
              onOpenAutoFocus={(event) => {
                if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
              }}
            >
              {choices}
            </PopoverContent>
          </Popover>
        )}
      </div>
    </PropertyRow>
  );
}

function BankChoices({
  banks,
  selected,
  artwork,
  onPick,
  sheet,
}: {
  banks: string[];
  selected: string | null;
  artwork: BankArtworkLookup;
  onPick: (name: string) => void;
  sheet: boolean;
}) {
  const [search, setSearch] = useState('');
  const typed = search.trim();
  const listed = banks.some((bank) => bankNameKey(bank) === bankNameKey(typed));
  const list = (
    <CommandList
      className={cn(
        'max-h-none',
        sheet ? 'min-h-0 flex-1 overscroll-contain p-1' : 'overflow-visible',
      )}
    >
      <CommandEmpty>Type the name of the bank.</CommandEmpty>
      <CommandGroup>
        {typed && !listed && (
          // Always listed while typed: its value matches whatever is typed.
          <CommandItem
            value={`use ${typed}`}
            keywords={[typed]}
            onSelect={() => onPick(typed)}
            className='gap-3 text-primary'
          >
            <Plus aria-hidden='true' />
            <span className='min-w-0 flex-1 wrap-anywhere'>{`Use "${typed}"`}</span>
          </CommandItem>
        )}
        {banks.map((bank) => {
          const checked = !!selected && bankNameKey(bank) === bankNameKey(selected);
          return (
            <CommandItem key={bank} value={bank} onSelect={() => onPick(bank)} checked={checked}>
              <BankChoiceLogo name={bank} artwork={artwork} className='size-6' />
              <span className='min-w-0 flex-1 wrap-anywhere'>{bank}</span>
              <Check
                aria-hidden='true'
                className={cn('ml-auto', checked ? 'opacity-100' : 'opacity-0')}
              />
            </CommandItem>
          );
        })}
      </CommandGroup>
    </CommandList>
  );
  return (
    <Command className={cn('bg-transparent', sheet && 'min-h-0 flex-1')}>
      <CommandInput
        aria-label='Search banks'
        placeholder='Search or type a bank…'
        value={search}
        onValueChange={setSearch}
        maxLength={BANK_ACCOUNT_BANK_NAME_MAX_LENGTH}
      />
      {sheet ? (
        list
      ) : (
        <ScrollArea
          type='auto'
          className='grid [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:max-h-64'
        >
          {list}
        </ScrollArea>
      )}
      <p className='border-t px-3 py-2 text-body-small text-muted-foreground'>
        {APPLIES_TO_IMPORTS}
      </p>
    </Command>
  );
}

function BankChoiceLogo({
  name,
  artwork,
  className,
}: {
  name: string;
  artwork: BankArtworkLookup;
  className: string;
}) {
  return (
    <BankLogo
      bank={{name, ...artwork(name)}}
      className={cn('text-caption shadow-none', className)}
      imageClassName='p-0.5'
    />
  );
}
