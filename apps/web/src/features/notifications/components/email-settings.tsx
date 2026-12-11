import {
  IMPORT_REMINDER_FIRST_DAY,
  IMPORT_REMINDER_LAST_DAY,
  type ImportReminder,
} from '@wisp/contracts';
import {useId} from 'react';

import {PropertyGroup, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {Skeleton} from '@/components/ui/skeleton';
import {useAddData} from '@/features/add-data/use-add-data';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {accountName} from '@/features/banking/utils/bank-account-name';

import {useImportReminders, useUpdateImportReminder} from '../api/use-import-reminders';
import {
  type ImportReminderAccount,
  importReminderAccounts,
} from '../utils/import-reminder-accounts';

const DAYS = Array.from(
  {length: IMPORT_REMINDER_LAST_DAY - IMPORT_REMINDER_FIRST_DAY + 1},
  (_, index) => IMPORT_REMINDER_FIRST_DAY + index,
);

/** Emails Wisp sends: a reminder per imported account the owner turns on, and security emails, which always go. */
export function EmailSettings() {
  const {importOn} = useAddData();
  const reminders = useImportReminders({enabled: importOn});
  const {bankConnections, isError, error, refetch} = useGetAllBankConnections();
  const failed = reminders.isError || (isError && !bankConnections);

  const emailList = () => {
    if (importOn && failed)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load import reminders"
          error={reminders.error ?? error}
          onRetry={() => {
            void reminders.refetch();
            void refetch();
          }}
        />
      );
    if (importOn && (!reminders.data || !bankConnections))
      return <Skeleton className='mt-2 h-32 w-full rounded-lg' />;
    return (
      <>
        {importOn && reminders.data && bankConnections && (
          <ImportReminderRows accounts={importReminderAccounts(reminders.data, bankConnections)} />
        )}
        <PropertyList>
          <PropertyRow id='setting-security-emails' label='Security emails' align='start'>
            <p className='py-1.5 text-body-small text-muted-foreground max-sm:py-3 pointer-coarse:py-3'>
              Wisp always sends these when your password or email address changes, or when someone
              turns off two-factor authentication.
            </p>
          </PropertyRow>
        </PropertyList>
      </>
    );
  };

  return (
    <PropertyGroup
      id='setting-emails'
      title='Emails'
      description={
        importOn
          ? 'Import reminders arrive on the day you choose each month. They stop after two in a row with no import.'
          : undefined
      }
    >
      {emailList()}
    </PropertyGroup>
  );
}

function ImportReminderRows({accounts}: {accounts: ImportReminderAccount[]}) {
  if (accounts.length === 0)
    return (
      <PropertyList>
        <PropertyRow label='Import reminders' align='start'>
          <p className='py-1.5 text-body-small text-muted-foreground max-sm:py-3 pointer-coarse:py-3'>
            Import a statement first, then turn on a reminder for its account here.
          </p>
        </PropertyRow>
      </PropertyList>
    );
  return accounts.map(({reminder, account}) => (
    <ImportReminderRow
      key={reminder.bankAccountId}
      reminder={reminder}
      name={accountName(account)}
    />
  ));
}

function reminderStatus(isSaving: boolean, day: ImportReminder['day'], paused: boolean) {
  if (isSaving) return 'Saving…';
  if (day === null) return 'Reminder off';
  if (paused)
    return 'Stopped after two reminders with no import. Your next import starts them again.';
  return `Reminder on day ${day} of each month`;
}

function ImportReminderRow({
  reminder: {bankAccountId, day, paused},
  name,
}: {
  reminder: ImportReminder;
  name: string;
}) {
  const update = useUpdateImportReminder();
  const dayId = useId();
  const status = reminderStatus(update.isPending, day, paused);
  return (
    <div data-testid='import-reminder-row'>
      <SwitchRow
        flush
        label={name}
        status={status}
        checked={day !== null}
        disabled={update.isPending}
        onCheckedChange={(checked) =>
          update.mutate({bankAccountId, day: checked ? IMPORT_REMINDER_FIRST_DAY : null})
        }
        switchTestId='import-reminder-switch'
      />
      {day !== null && (
        <PropertyList>
          <PropertyRow label='Day of the month' htmlFor={dayId}>
            <Select
              value={String(day)}
              disabled={update.isPending}
              onValueChange={(value) => update.mutate({bankAccountId, day: Number(value)})}
            >
              <SelectTrigger id={dayId} className='w-24 max-w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DAYS.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </PropertyRow>
        </PropertyList>
      )}
    </div>
  );
}
