import {DEMO_ERROR_MESSAGES, IMPORT_REMINDER_FIRST_DAY, type ImportReminder} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO} from 'date-fns';
import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {PropertyGroup} from '@/components/core/property-row';
import {Switch} from '@/components/core/switch';
import {
  type ReminderSave,
  useImportReminders,
  useReminderSave,
  useUpdateImportReminders,
} from '@/features/banking/api/import-reminders';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {BankMark} from '@/features/banking/components/bank-mark';
import {ReminderDay} from '@/features/banking/components/reminder-day';
import {useIsOnline} from '@/hooks/use-connection';
import {useLockedInDemo} from '@/hooks/use-current-account';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';
import {longDayLabel} from '@/utils/day-labels';
import {knowledgeOf} from '@/utils/knowledge';
import {offlineReason} from '@/utils/offline-reason';
import {withoutText} from '@/utils/save-failure';

import {
  type ImportReminderAccount,
  importReminderAccounts,
  remindersDiffer,
} from '../utils/import-reminder-accounts';

const TITLE = 'Emails';
const DETAIL = 'A monthly reminder to add your latest statement.';
const NO_ACCOUNTS = 'After you add a statement, you can turn on a reminder for its account here.';
const SAVE_FAILED = "Couldn't save. Try again.";
const OFFLINE = offlineReason('save');
const LONGEST_DATE = '2026-09-28';
const USUAL_STATUS = 'Last imported 30 days ago';

const nextEmail = (date: string, status: string) =>
  `Next email on ${longDayLabel(date)}\u00a0· ${status}`;

export function ImportReminders() {
  const {
    data: listed,
    isPlaceholderData,
    isError,
    error,
    fetchStatus,
    refetch,
  } = useImportReminders();
  const {bankConnections, ...connections} = useGetAllBankConnections();
  const accounts = listed && bankConnections && importReminderAccounts(listed, bankConnections);
  const differ = remindersDiffer(listed, bankConnections);
  const reminders = {
    data: differ ? undefined : listed,
    isPlaceholderData,
    isError,
    error,
    fetchStatus,
    refetch,
  };
  const failure = useHeldFailure(reminders, {
    countsFailedRefresh: true,
    section: {missing: !bankConnections || differ, reads: [connections]},
  });
  const knowledge = [
    knowledgeOf(reminders),
    knowledgeOf({...connections, data: bankConnections}, {isOlder: differ}),
  ];
  const isReading = connections.fetchStatus !== 'idle' || fetchStatus !== 'idle';
  const size = useKnownSize('import-reminders', accounts?.length);

  if (accounts && accounts.length > 0)
    return (
      <ReminderGroup
        accounts={accounts}
        awaitsList={differ && (isReading || failure !== undefined)}
        refreshFailure={failure}
      />
    );
  const content = () => {
    if (knowledge.every((is) => is === 'known'))
      return <p className='text-copy text-pretty text-ink-quiet'>{NO_ACCOUNTS}</p>;
    if (failure) return <FailedLoad title="Couldn't load import reminders" failure={failure} />;
    if (!knowledge.includes('awaited')) return null;
    return (
      <div role='status'>
        <span className='sr-only'>Loading import reminders</span>
        {size === 0 && !differ ? (
          <p className='text-copy text-pretty'>
            <WordBone words={NO_ACCOUNTS} />
          </p>
        ) : (
          Array.from({length: size || 1}, (_, index) => (
            <Switch
              key={index}
              loading
              mark={<LineBone className='size-bank-mark' />}
              label={<WordBone words='Example account' />}
              waitsFor='Loading the reminder'
              lineRoom={nextEmail(LONGEST_DATE, USUAL_STATUS)}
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

const useReminderLocked = () => useLockedInDemo('PUT /import-reminders/:bankAccountId');

function ReminderGroup({
  accounts,
  awaitsList,
  refreshFailure,
}: {
  accounts: ImportReminderAccount[];
  awaitsList: boolean;
  refreshFailure: Failure | undefined;
}) {
  const online = useIsOnline();
  const isLocked = useReminderLocked();
  const update = useUpdateImportReminders();
  const asked = useReminderSave();
  const dayFailure = useFailureInPlace(SAVE_FAILED);
  const accountName = useAccountName();
  const artwork = useBankArtwork(accounts.map(({account}) => account.bankName));
  const on = accounts.flatMap(({reminder: {bankAccountId, day}}) =>
    day === null ? [] : [{bankAccountId, day}],
  );
  const day = on[0]?.day ?? IMPORT_REMINDER_FIRST_DAY;
  const sameDay = on.every((reminder) => reminder.day === day);

  const detail = () => {
    if (isLocked) return DEMO_ERROR_MESSAGES.needs_real_account;
    return online ? DETAIL : OFFLINE;
  };

  const save = async (next: ReminderSave, report: (error: unknown) => void) => {
    try {
      await update.mutateAsync(next);
    } catch (error) {
      report(error);
    }
  };
  return (
    <PropertyGroup
      title={TITLE}
      detail={
        <FailingLine failure={online ? dayFailure.inPlace : withoutText(dayFailure.inPlace)}>
          <HoldRoom as='text' room={[DETAIL, OFFLINE]}>
            {detail()}
          </HoldRoom>
        </FailingLine>
      }
      action={
        <ReminderDay
          day={sameDay ? day : null}
          saving={asked?.isNewDay === true}
          locked={
            isLocked ||
            on.length === 0 ||
            awaitsList ||
            !online ||
            (asked !== undefined && !asked.isNewDay)
          }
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
        const isOwn =
          asked !== undefined && !asked.isNewDay && asked.bankAccountIds.includes(bankAccountId);
        return (
          <ReminderSwitch
            key={bankAccountId}
            reminder={reminder}
            name={accountName(account)}
            mark={<BankMark name={account.bankName} artwork={artwork(account.bankName)} />}
            saving={isOwn}
            locked={isLocked || !online || (asked !== undefined && !isOwn)}
            onChange={(checked, report) =>
              void save({bankAccountIds: [bankAccountId], day: checked ? day : null}, report)
            }
          />
        );
      })}
      {refreshFailure && (
        <FailedLoad
          size='line'
          title="Couldn't refresh import reminders"
          failure={refreshFailure}
        />
      )}
    </PropertyGroup>
  );
}

function lastImport({lastImportedAt, paused}: ImportReminder) {
  if (paused) return 'Stopped until your next import';
  if (!lastImportedAt) return 'No statement imported yet';
  const days = differenceInCalendarDays(new Date(), parseISO(lastImportedAt));
  if (days <= 0) return 'Last imported today';
  if (days === 1) return 'Last imported yesterday';
  return `Last imported ${days.toLocaleString()}\u00a0days ago`;
}

function ReminderSwitch({
  reminder,
  name,
  mark,
  saving,
  locked,
  onChange,
}: {
  reminder: ImportReminder;
  name: string;
  mark: ReactNode;
  saving: boolean;
  locked: boolean;
  onChange: (checked: boolean, report: (error: unknown) => void) => void;
}) {
  const online = useIsOnline();
  const failure = useFailureInPlace(SAVE_FAILED);
  const {day, nextEmailDate} = reminder;
  const status = lastImport(reminder);
  const isDated = day !== null && nextEmailDate !== null;
  return (
    <Switch
      mark={mark}
      label={name}
      detail={isDated ? nextEmail(nextEmailDate, status) : status}
      lineRoom={nextEmail(LONGEST_DATE, status)}
      checked={day !== null}
      saving={saving}
      disabled={locked}
      failure={online ? failure.inPlace : withoutText(failure.inPlace)}
      onCheckedChange={(checked) => onChange(checked, failure.attempt())}
    />
  );
}
