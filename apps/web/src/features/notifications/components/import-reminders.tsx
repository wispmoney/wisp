import {IMPORT_REMINDER_FIRST_DAY, type ImportReminder} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO} from 'date-fns';
import {type ReactNode, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {FailingLine} from '@/components/core/gives-way';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {PropertyGroup} from '@/components/core/property-row';
import {Switch} from '@/components/core/switch';
import {
  useImportReminders,
  useUpdateImportReminders,
} from '@/features/banking/api/import-reminders';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {BankMark} from '@/features/banking/components/bank-mark';
import {useIsOnline} from '@/hooks/use-connection';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';
import {longDayLabel} from '@/utils/day-labels';
import {offlineReason} from '@/utils/offline-reason';

import {
  type ImportReminderAccount,
  importReminderAccounts,
} from '../utils/import-reminder-accounts';
import {ReminderDay} from './reminder-day';

const TITLE = 'Emails';
const DETAIL = 'A monthly reminder to import your latest statement.';
const NO_ACCOUNTS =
  'After you import a statement, you can turn on a reminder for its account here.';
const SAVE_FAILED = "Couldn't save the import reminder. Try again.";
const OFFLINE = offlineReason('save');
const LONGEST_DATE = '2026-09-28';

const nextEmail = (date: string, status: string) =>
  `Next email on ${longDayLabel(date)} · ${status}`;

export function ImportReminders() {
  const reminders = useImportReminders();
  const {bankConnections, ...connections} = useGetAllBankConnections();
  const failure = useHeldFailure(reminders, {
    section: {missing: !bankConnections, reads: [connections]},
  });
  const accounts =
    reminders.data && bankConnections && importReminderAccounts(reminders.data, bankConnections);
  const size = useKnownSize('import-reminders', accounts?.length);

  if (accounts && accounts.length > 0) return <ReminderGroup accounts={accounts} />;
  const content = () => {
    if (accounts) return <p className='text-copy text-balance text-ink-quiet'>{NO_ACCOUNTS}</p>;
    if (failure) return <FailedLoad title="Couldn't load import reminders" failure={failure} />;
    return (
      <div role='status'>
        <span className='sr-only'>Loading import reminders</span>
        {size === 0 ? (
          <p className='text-copy text-balance'>
            <WordBone words={NO_ACCOUNTS} />
          </p>
        ) : (
          Array.from({length: size ?? 1}, (_, index) => (
            <Switch
              key={index}
              loading
              mark={<LineBone className='size-bank-mark' />}
              label={<WordBone words='Example account' />}
              waitsFor='Loading the reminder'
            />
          ))
        )}
      </div>
    );
  };
  return (
    <PropertyGroup title={TITLE} detail={DETAIL}>
      {content()}
    </PropertyGroup>
  );
}

type Asked = {bankAccountIds: string[]; day: number | null; isNewDay: boolean};

function ReminderGroup({accounts}: {accounts: ImportReminderAccount[]}) {
  const online = useIsOnline();
  const update = useUpdateImportReminders();
  const [asked, setAsked] = useState<Asked>();
  const dayFailure = useFailureInPlace(SAVE_FAILED);
  const accountName = useAccountName();
  const artwork = useBankArtwork(accounts.map(({account}) => account.bankName));
  const on = accounts.flatMap(({reminder: {bankAccountId, day}}) =>
    day === null ? [] : [{bankAccountId, day}],
  );
  const day = on[0]?.day ?? IMPORT_REMINDER_FIRST_DAY;
  const sameDay = on.every((reminder) => reminder.day === day);

  const save = async (next: Asked, report: (error: unknown) => void) => {
    setAsked(next);
    try {
      await update.mutateAsync(next);
    } catch (error) {
      report(error);
    } finally {
      setAsked(undefined);
    }
  };
  return (
    <PropertyGroup
      title={TITLE}
      detail={<FailingLine failure={dayFailure.inPlace}>{DETAIL}</FailingLine>}
      action={
        <ReminderDay
          day={sameDay ? day : null}
          saving={asked?.isNewDay === true}
          locked={on.length === 0 || !online || asked?.isNewDay === false}
          onChange={(next) =>
            void save(
              {
                bankAccountIds: on.map(({bankAccountId}) => bankAccountId),
                day: next,
                isNewDay: true,
              },
              dayFailure.attempt(),
            )
          }
        />
      }
    >
      {accounts.map(({reminder, account}) => {
        const {bankAccountId} = reminder;
        const isOwn = asked?.isNewDay === false && asked.bankAccountIds.includes(bankAccountId);
        return (
          <ReminderSwitch
            key={bankAccountId}
            reminder={reminder}
            name={accountName(account)}
            mark={<BankMark round name={account.bankName} artwork={artwork(account.bankName)} />}
            saving={isOwn}
            locked={asked !== undefined && !isOwn}
            dateIsOld={asked?.isNewDay === true}
            onChange={(checked, report) =>
              void save(
                {bankAccountIds: [bankAccountId], day: checked ? day : null, isNewDay: false},
                report,
              )
            }
          />
        );
      })}
    </PropertyGroup>
  );
}

function lastImport({lastImportedAt, paused}: ImportReminder) {
  if (paused) return 'Stopped until your next import';
  if (!lastImportedAt) return 'No statement imported yet';
  const days = differenceInCalendarDays(new Date(), parseISO(lastImportedAt));
  if (days <= 0) return 'Last imported today';
  if (days === 1) return 'Last imported yesterday';
  return `Last imported ${days.toLocaleString()} days ago`;
}

function ReminderSwitch({
  reminder,
  name,
  mark,
  saving,
  locked,
  dateIsOld,
  onChange,
}: {
  reminder: ImportReminder;
  name: string;
  mark: ReactNode;
  saving: boolean;
  locked: boolean;
  dateIsOld: boolean;
  onChange: (checked: boolean, report: (error: unknown) => void) => void;
}) {
  const online = useIsOnline();
  const failure = useFailureInPlace(SAVE_FAILED);
  const {day, nextEmailDate} = reminder;
  const status = lastImport(reminder);
  const isDated = day !== null && nextEmailDate !== null && !dateIsOld;
  return (
    <Switch
      mark={mark}
      label={name}
      detail={isDated ? nextEmail(nextEmailDate, status) : status}
      lineRoom={nextEmail(LONGEST_DATE, status)}
      checked={day !== null}
      saving={saving}
      disabled={locked}
      whyOff={online || saving ? undefined : OFFLINE}
      failure={failure.inPlace}
      onCheckedChange={(checked) => onChange(checked, failure.attempt())}
    />
  );
}
