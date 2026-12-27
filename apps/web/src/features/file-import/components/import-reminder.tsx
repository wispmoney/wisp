import {
  IMPORT_REMINDER_FIRST_DAY,
  IMPORT_REMINDER_LAST_DAY,
  type ImportReminder,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';
import {useEffect} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {SelectField} from '@/components/core/select-field';
import {Switch} from '@/components/core/switch';
import {useUpdateImportReminders} from '@/features/banking/api/import-reminders';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';

import {type SummaryReads, lacksReminder} from './use-summary-reads';

const LABEL = 'Remind me every month to add the next file';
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
  if (on.length < own.length) return `By email, on for ${on.length} of ${own.length} accounts`;
  const sent = on.find(({paused}) => !paused);
  return sent ? nextEmail(sent.nextEmailDate) : 'Stopped until your next import';
}

export function MonthlyReminder({
  reminders,
  accountIds,
}: {
  reminders: SummaryReads['reminders'];
  accountIds: readonly string[];
}) {
  const isUnknown =
    lacksReminder(reminders, accountIds) &&
    (reminders.fetchStatus !== 'idle' || !reminders.isSuccess);
  const loadFailure = useHeldFailure({...reminders, data: isUnknown ? undefined : reminders.data});
  const update = useUpdateImportReminders({failsInPlace: true});
  const failure = useFailureReport(SAVE_FAILED);
  const {trackShown} = failure;
  useEffect(() => trackShown(true), [trackShown]);

  const own = isUnknown
    ? undefined
    : reminders.data?.filter(({bankAccountId}) => accountIds.includes(bankAccountId));
  if (own?.length === 0) return null;
  const on = own?.every(isOn) ?? false;
  const day = (own?.find(isOn) ?? reminders.data?.find(isOn))?.day ?? IMPORT_REMINDER_FIRST_DAY;
  const save = async (changed: readonly ImportReminder[], next: number | null) => {
    const report = failure.attempt();
    try {
      await update.mutateAsync({
        bankAccountIds: changed.map(({bankAccountId}) => bankAccountId),
        day: next,
      });
    } catch (error) {
      report(error);
    }
  };
  const shape = (
    <div data-testid='import-reminder'>
      {own ? (
        <Switch
          label={LABEL}
          detail={stateLine(own)}
          lineRoom={OFF}
          checked={on}
          saving={update.isPending}
          failure={failure.inPlace}
          onCheckedChange={(checked) =>
            void (checked
              ? save(
                  own.filter((one) => !isOn(one)),
                  day,
                )
              : save(own, null))
          }
        />
      ) : (
        <Switch loading label={LABEL} waitsFor='Loading the reminder' failure={failure.inPlace} />
      )}
      <div className={cn(!on && 'invisible')}>
        <SelectField
          look='text'
          label='Day of the month'
          value={String(day)}
          options={DAYS}
          busy={update.isPending}
          onValueChange={(value) => own && void save(own, Number(value))}
        />
      </div>
    </div>
  );
  if (!loadFailure) return shape;
  return (
    <div className='grid items-center *:col-start-1 *:row-start-1'>
      <FailedLoad size='line' title="Couldn't load the monthly reminder" failure={loadFailure} />
      <div aria-hidden inert className='invisible'>
        {shape}
      </div>
    </div>
  );
}
