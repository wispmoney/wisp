import type {BankAccount} from '@wisp/contracts';
import {useId, useState} from 'react';

import {notice} from '@/components/core/notice';
import {PendingLabel} from '@/components/shared/pending-label';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {wasToasted} from '@/utils/api';

import {useSetAccountBalance} from '../api/use-set-account-balance';
import {
  ADD_BALANCE,
  BALANCE_HELP,
  type BalanceAction,
  INVALID_BALANCE,
  balanceLabel,
  describeBalanceFailure,
  parseBalanceAmount,
} from '../utils/balance-copy';

function BalanceForm({
  accountId,
  label,
  currency,
  initial = '',
  autoFocus,
  onCancel,
  onSaved,
}: {
  accountId: string;
  label: string;
  currency: string;
  initial?: string;
  autoFocus?: boolean;
  onCancel: () => void;
  onSaved: (account: BankAccount) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const {setAccountBalance, isPending} = useSetAccountBalance();

  const save = async () => {
    const amount = parseBalanceAmount(value);
    setInvalid(amount === null);
    if (amount === null || isPending) return;
    try {
      onSaved(await setAccountBalance({accountId, amount}));
    } catch (error) {
      if (wasToasted(error)) return;
      const {title, description} = describeBalanceFailure(error).copy;
      notice.failure(title, {description, id: `account-balance-failed-${accountId}`});
    }
  };

  const saveButton = (
    <Button type='submit' disabled={isPending} className='md:order-2'>
      {isPending ? <PendingLabel>Saving…</PendingLabel> : 'Save'}
    </Button>
  );
  const amountField = (
    <div className='relative'>
      <Input
        id={`${id}-amount`}
        inputMode='decimal'
        autoComplete='off'
        autoFocus={autoFocus}
        placeholder='0.00'
        value={value}
        disabled={isPending}
        aria-invalid={invalid || undefined}
        aria-describedby={
          invalid ? `${id}-currency ${id}-help ${id}-error` : `${id}-currency ${id}-help`
        }
        onChange={(event) => {
          setValue(event.target.value);
          setInvalid(false);
        }}
        className='peer pr-14 numeric max-sm:h-12'
      />
      <span
        id={`${id}-currency`}
        className='pointer-events-none absolute inset-y-0 right-3 flex items-center text-body-small text-muted-foreground peer-disabled:opacity-50'
      >
        {currency}
      </span>
    </div>
  );
  const fields = (
    <div className='grid grid-cols-1 gap-2'>
      <div className='grid grid-cols-1 gap-0.5'>
        <label htmlFor={`${id}-amount`} className='text-body font-medium wrap-anywhere'>
          {label}
        </label>
        <p id={`${id}-help`} className='text-body-small text-muted-foreground'>
          {BALANCE_HELP}
        </p>
      </div>
      {amountField}
      {invalid && (
        <FieldError id={`${id}-error`} role='alert'>
          {INVALID_BALANCE.title}. {INVALID_BALANCE.description}
        </FieldError>
      )}
    </div>
  );

  return (
    <form
      noValidate
      className='grid grid-cols-1 gap-4'
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <ResponsiveDialogBody>{fields}</ResponsiveDialogBody>
      <ResponsiveDialogFooter className='gap-2'>
        {saveButton}
        <Button type='button' variant='outline' className='md:order-1' onClick={onCancel}>
          Cancel
        </Button>
      </ResponsiveDialogFooter>
    </form>
  );
}

function toTwoDecimals(amount: string) {
  const [whole, fraction = ''] = amount.split('.');
  return `${whole}.${fraction.padEnd(2, '0').slice(0, 2)}`;
}

export function AccountBalanceAction({
  account,
  action,
}: {
  account: BankAccount;
  action: Exclude<BalanceAction, null>;
}) {
  const [open, setOpen] = useState(false);
  const source = action === 'edit' ? 'stated' : null;
  const name = useAccountName()(account);

  return (
    <>
      <TextAction
        onClick={() => setOpen(true)}
        aria-label={source ? `Edit balance of ${name}` : `${ADD_BALANCE} of ${name}`}
        className={
          source ? '-mr-2 h-auto py-0 text-body-small max-sm:-my-3 pointer-coarse:-my-3' : '-mr-2'
        }
      >
        {source ? 'Edit' : ADD_BALANCE}
      </TextAction>
      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogContent dismiss='cancel' className='md:w-120'>
          <ResponsiveDialogHeader className='text-start'>
            <ResponsiveDialogTitle>{source ? 'Edit balance' : ADD_BALANCE}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>
              {balanceLabel(name)}
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          {open && (
            <BalanceForm
              accountId={account.id}
              label={balanceLabel(name)}
              currency={account.currency}
              initial={source ? toTwoDecimals(account.currentBalanceAmount!) : ''}
              autoFocus
              onCancel={() => setOpen(false)}
              onSaved={() => setOpen(false)}
            />
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
