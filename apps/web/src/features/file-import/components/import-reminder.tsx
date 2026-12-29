import {
  IMPORT_REMINDER_FIRST_DAY,
  IMPORT_REMINDER_LAST_DAY,
  type ImportReminder,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {KeepsRoom} from '@/components/core/keeps-room';
import {SelectField} from '@/components/core/select-field';
import {Switch} from '@/components/core/switch';
import {useUpdateImportReminders} from '@/features/banking/api/import-reminders';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';

import {type SummaryReads, lacksReminder} from './use-summary-reads';

const LABEL = 'Remind me every month to add the next statement';
const OFF = 'By email, off';
const SAVE_FAILED = "Couldn't save the reminder. Try again.";

const DAYS = Array.from(
  {length: IMPORT_REMINDER_LAST_DAY - IMPORT_REMINDER_FIRST_DAY + 1},
  (_, index) => {
    const day = String(IMPORT_REMINDER_FIRST_DAY + index);
    return {value: day, label: `Day ${day}`};
  },
);

const nextEmail = (date: string | null) =>
  date ? `Next email on ${format(parseISO(date), 'd MMMM')}` : 'By email, on';

const isOn = ({day}: ImportReminder) => day !== null;

function stateLine(own: readonly ImportReminder[]) {
  const on = own.filter(isOn);
  if (on.length === 0) return OFF;
  if (on.length < own.length)
    return `By email, on for ${formatCount(on.length)} of ${countLabel(own.length, 'account')}`;
  const sent = on.filter(({paused}) => !paused);
  if (sent.length === 0) return 'Stopped until your next import';
  const dates = sent.flatMap(({nextEmailDate}) => nextEmailDate ?? []).sort();
  return nextEmail(dates[0] ?? null);
}

type Asked = {bankAccountIds: string[]; day: number | null};
type AskedDay = {bankAccountIds: string[]; day: number};

export function MonthlyReminder({
  reminders,
  accountIds,
}: {
  reminders: SummaryReads['reminders'];
  accountIds: readonly string[];
}) {
  const isUnread =
    lacksReminder(reminders, accountIds) &&
    (reminders.fetchStatus !== 'idle' || !reminders.isSuccess);
  const [tookRoom] = useState(isUnread);
  const [isSettled, setSettled] = useState(!isUnread);
  if (!isSettled && !isUnread) setSettled(true);
  const known = isSettled ? reminders.data : undefined;
  const loadFailure = useHeldFailure({...reminders, data: known});
  const update = useUpdateImportReminders();
  const failure = useFailureInPlace(SAVE_FAILED);
  const [asked, setAsked] = useState<Asked>();
  const [failedDay, setFailedDay] = useState<AskedDay>();
  const dayField = useRef<HTMLButtonElement>(null);

  const own = known?.filter(({bankAccountId}) => accountIds.includes(bankAccountId));
  if (own?.length === 0 && !tookRoom) return null;
  const on = asked ? asked.day !== null : (own?.length ?? 0) > 0 && own!.every(isOn);
  const days = new Set(own?.filter(isOn).map((one) => one.day));
  const day = [...days][0] ?? known?.find(isOn)?.day ?? IMPORT_REMINDER_FIRST_DAY;
  const ownDay = days.size > 1 ? null : day;
  const shownDay = asked?.day ?? failedDay?.day ?? ownDay;
  const save = async (next: Asked) => {
    const report = failure.attempt();
    setAsked(next);
    try {
      await update.mutateAsync(next);
      return true;
    } catch (error) {
      report(error);
      return false;
    } finally {
      setAsked(undefined);
    }
  };
  const saveDay = async (next: AskedDay) => {
    if (failedDay) setFailedDay(next);
    const isSaved = await save(next);
    setFailedDay(isSaved ? undefined : next);
  };
  const idsOf = (some: readonly ImportReminder[]) => some.map(({bankAccountId}) => bankAccountId);
  const shape = (
    <div data-testid='import-reminder'>
      {own ? (
        <Switch
          label={LABEL}
          detail={failedDay ? 'Not saved' : stateLine(own)}
          lineRoom={OFF}
          checked={on}
          saving={update.isPending}
          failure={failure.inPlace}
          holdsFailureRoom
          onCheckedChange={(checked) => {
            setFailedDay(undefined);
            void save(
              checked
                ? {bankAccountIds: idsOf(own.filter((one) => !isOn(one))), day}
                : {bankAccountIds: idsOf(own), day: null},
            );
          }}
        />
      ) : (
        <Switch
          loading
          label={LABEL}
          waitsFor='Loading the reminder'
          failure={failure.inPlace}
          holdsFailureRoom
        />
      )}
      <div className='flex items-center justify-between gap-4'>
        <div className={cn('min-w-0', !on && 'invisible')}>
          <SelectField
            ref={dayField}
            look='text'
            label='Day of the month'
            value={shownDay === null ? '' : String(shownDay)}
            shown={shownDay === null ? 'Different days' : undefined}
            options={DAYS}
            busy={update.isPending}
            onValueChange={(value) =>
              own && void saveDay({bankAccountIds: idsOf(own), day: Number(value)})
            }
          />
        </div>
        <KeepsRoom gone={!failedDay} returnTo={dayField}>
          <Button
            variant='text'
            busy={update.isPending}
            busyLabel='Saving…'
            onClick={() => failedDay && void saveDay(failedDay)}
          >
            Try again
          </Button>
        </KeepsRoom>
      </div>
    </div>
  );
  if (!loadFailure && own?.length !== 0) return shape;
  return (
    <HoldRoom room={[shape]}>
      {loadFailure && (
        <FailedLoad size='line' title="Couldn't load the monthly reminder" failure={loadFailure} />
      )}
    </HoldRoom>
  );
}
