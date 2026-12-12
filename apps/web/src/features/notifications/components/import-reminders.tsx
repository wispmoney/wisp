import {
  IMPORT_REMINDER_FIRST_DAY,
  IMPORT_REMINDER_LAST_DAY,
  type ImportReminder,
} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO} from 'date-fns';
import type {ReactNode} from 'react';

import {ResponsiveSelect} from '@/components/shared/responsive-select';
import {LoadErrorState} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {useBankArtwork} from '@/features/accounts/api/use-bank-artwork';
import {BankMark} from '@/features/accounts/components/bank-mark';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {accountName} from '@/features/banking/utils/bank-account-name';
import {Bone, SentenceBone, TextBone} from '@/features/dashboard/components/loading';
import {ListBones} from '@/features/settings/components/list-bones';
import {ScrollingGroup} from '@/features/settings/components/pinned-settings';
import {useKnownSize} from '@/hooks/use-known-size';

import {useImportReminders, useUpdateImportReminders} from '../api/use-import-reminders';
import {
  type ImportReminderAccount,
  importReminderAccounts,
} from '../utils/import-reminder-accounts';

const NO_ACCOUNTS =
  'After you import a statement, you can turn on a reminder for its account here.';
const DESCRIPTION = 'A monthly reminder to import your latest statement.';

const ORDINALS = new Intl.PluralRules('en', {type: 'ordinal'});
const SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = {one: 'st', two: 'nd', few: 'rd'};

const ordinal = (day: number) => `${day}${SUFFIXES[ORDINALS.select(day)] ?? 'th'}`;

const DAYS = Array.from(
  {length: IMPORT_REMINDER_LAST_DAY - IMPORT_REMINDER_FIRST_DAY + 1},
  (_, index) => {
    const day = IMPORT_REMINDER_FIRST_DAY + index;
    return {value: String(day), label: ordinal(day)};
  },
);

/** The monthly reminder email each imported account can have, all sent on one day the owner picks. */
export function ImportReminders() {
  const reminders = useImportReminders();
  const {bankConnections, isError, error, refetch} = useGetAllBankConnections();
  const accounts =
    reminders.data && bankConnections && importReminderAccounts(reminders.data, bankConnections);
  const size = useKnownSize('import-reminders', accounts?.length);

  if (reminders.isError || (isError && !bankConnections))
    return (
      <ScrollingGroup title='Emails' description={DESCRIPTION}>
        <LoadErrorState
          size='section'
          title="Couldn't load import reminders"
          error={reminders.error ?? error}
          onRetry={() => {
            void reminders.refetch();
            void refetch();
          }}
        />
      </ScrollingGroup>
    );
  if (!accounts)
    return (
      <ScrollingGroup
        title='Emails'
        description={DESCRIPTION}
        action={
          !!size && (
            <span className='text-body-small'>
              <SentenceBone>Send on the 5th</SentenceBone>
            </span>
          )
        }
      >
        <ListBones
          label='Loading import reminders'
          size={size}
          empty={NO_ACCOUNTS}
          row={
            <SwitchRow
              flush
              loading
              mark={<Bone className='size-9 shrink-0 rounded-md' />}
              label={<TextBone className='w-[9em]' />}
              status={<TextBone className='w-[12em]' />}
            />
          }
        />
      </ScrollingGroup>
    );
  if (accounts.length === 0)
    return (
      <ScrollingGroup title='Emails' description={DESCRIPTION}>
        <p className='py-3 text-body-small text-muted-foreground'>{NO_ACCOUNTS}</p>
      </ScrollingGroup>
    );
  return <ReminderGroup accounts={accounts} />;
}

function ReminderGroup({accounts}: {accounts: ImportReminderAccount[]}) {
  const update = useUpdateImportReminders();
  const artwork = useBankArtwork(accounts.map(({account}) => account.bankName));
  const on = accounts.flatMap(({reminder: {bankAccountId, day}}) =>
    day === null ? [] : [{bankAccountId, day}],
  );
  const day = on[0]?.day ?? IMPORT_REMINDER_FIRST_DAY;
  const sameDay = on.every((reminder) => reminder.day === day);
  return (
    <ScrollingGroup
      title='Emails'
      description={DESCRIPTION}
      action={
        <ResponsiveSelect
          title='Day of the month'
          description='Choose the day your reminders are sent'
          aria-label='Send on'
          value={sameDay ? String(day) : ''}
          shown={sameDay ? `Send on the ${ordinal(day)}` : 'Send on different days'}
          // With every reminder off there is nothing to save a day on.
          disabled={on.length === 0 || update.isPending}
          options={DAYS}
          onValueChange={(value) =>
            update.mutate({
              bankAccountIds: on.map(({bankAccountId}) => bankAccountId),
              day: Number(value),
            })
          }
          // The margins keep the heading line's height, and the text level with the heading.
          className='relative z-10 -mr-2 -mb-1.5 h-8 w-fit gap-1.5 border-transparent bg-transparent px-2 text-body-small hover:bg-accent max-sm:-mt-2 max-sm:-mb-3 max-sm:h-11 pointer-coarse:-mt-2 pointer-coarse:-mb-3 pointer-coarse:h-11'
        />
      }
    >
      {accounts.map(({reminder, account}) => (
        <ReminderRow
          key={reminder.bankAccountId}
          reminder={reminder}
          name={accountName(account)}
          day={day}
          mark={<BankMark large name={account.bankName} artwork={artwork(account.bankName)} />}
        />
      ))}
    </ScrollingGroup>
  );
}

function reminderStatus({lastImportedAt, paused}: ImportReminder) {
  if (paused) return 'Stopped until your next import';
  if (!lastImportedAt) return 'No statement imported yet';
  const days = differenceInCalendarDays(new Date(), parseISO(lastImportedAt));
  if (days <= 0) return 'Last imported today';
  if (days === 1) return 'Last imported yesterday';
  return `Last imported ${days.toLocaleString()} days ago`;
}

function ReminderRow({
  reminder,
  name,
  day,
  mark,
}: {
  reminder: ImportReminder;
  name: string;
  /** The day a reminder turned on here gets. */
  day: number;
  mark: ReactNode;
}) {
  const update = useUpdateImportReminders();
  return (
    <SwitchRow
      flush
      mark={mark}
      label={name}
      status={reminderStatus(reminder)}
      checked={reminder.day !== null}
      disabled={update.isPending}
      onCheckedChange={(checked) =>
        update.mutate({bankAccountIds: [reminder.bankAccountId], day: checked ? day : null})
      }
      data-testid='import-reminder-row'
      switchTestId='import-reminder-switch'
    />
  );
}
