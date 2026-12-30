import type {BankImportDoubtfulRow, BankImportSummary} from '@wisp/contracts';
import {useEffect, useEffectEvent, useState} from 'react';

import {Button} from '@/components/core/button';
import {FigureRoom, MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {LoadedListEnd} from '@/components/core/list-end';
import {notice} from '@/components/core/notice';
import {Row} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {StepAction} from '@/components/core/step-form';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useGrownList} from '@/hooks/use-grown-list';
import {useMounted} from '@/hooks/use-mounted';
import {HttpError, NetworkError, SessionChangedError, errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';
import {pageLanded} from '@/utils/page-changes';

import {useResolveDoubtfulRow} from '../api/use-bank-import-doubtful-rows';
import {
  type DuplicateAnswers,
  amountOf,
  answerRoom,
  answerTo,
  answerWords,
  fileRowDate,
  fileRowName,
} from '../utils/duplicate-answers';
import {ImportFrame} from './import-frame';

const hasNoSuchMatch = (error: unknown) => errorCode(error, ['not_a_candidate']) !== undefined;

const hasChanged = (error: unknown) =>
  hasNoSuchMatch(error) || (error instanceof HttpError && [404, 409].includes(error.status));

const stopsSaving = (error: unknown) =>
  error instanceof NetworkError ||
  (error instanceof HttpError && [401, 429].includes(error.status));

const ALREADY_ANSWERED = 'Already answered';
const MATCH_GONE = 'The match is gone. Answer this one again.';

export function SaveAnswers({
  summary,
  rows,
  answers,
  onQuestion,
  onSaved,
  onRefused,
  onChanged,
  onDone,
  onPrevious,
  onLater,
}: {
  summary: BankImportSummary;
  rows: readonly BankImportDoubtfulRow[];
  answers: DuplicateAnswers;
  onQuestion: (at: number) => void;
  onSaved: (rowIds: ReadonlySet<string>) => void;
  onRefused: (matches: ReadonlyMap<string, string>) => void;
  onChanged: (kept: ReadonlySet<string>) => Promise<void>;
  onDone: (summary: BankImportSummary, said?: string) => void;
  onPrevious: () => void;
  onLater: () => void;
}) {
  const {resolveDoubtfulRow} = useResolveDoubtfulRow();
  const isHere = useMounted();
  const {count: shown, showMore} = useGrownList(`answers ${summary.id}`);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [elsewhere, setElsewhere] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [finished, setFinished] = useState<{summary: BankImportSummary}>();
  const forgetSettled = useEffectEvent(() => onSaved(new Set([...saved, ...elsewhere])));
  useEffect(() => () => forgetSettled(), []);
  const answered = rows.flatMap((row) => {
    if (elsewhere.has(row.id)) return [];
    const answer = answerTo(row, answers);
    return answer ? [{row, answer}] : [];
  });
  const noticeId = `bank-import-answers-${summary.id}`;
  const failure = useFailureInPlace(
    [`Couldn't save ${countLabel(rows.length, 'answer')}. Try again.`, MATCH_GONE],
    {toastId: noticeId},
  );
  const left = rows.filter((row) => !elsewhere.has(row.id)).length - answered.length;
  const locked = saving || finished !== undefined;

  const save = async () => {
    const report = failure.attempt();
    setSaving(true);
    setFailed(new Set());
    const done = new Set<string>();
    const answeredElsewhere = new Set(elsewhere);
    const refused = new Set<string>();
    const withoutMatch = new Map<string, string>();
    let latest = summary;
    let problem: unknown;
    let isOutdated = false;
    // apps/web/docs/file-import.md, "File import screens": answers save one at a time.
    for (const {row, answer} of answered) {
      try {
        latest = await resolveDoubtfulRow({importId: summary.id, rowId: row.id, ...answer});
      } catch (error) {
        if (error instanceof SessionChangedError) return;
        if (errorCode(error, ['row_answered'])) {
          answeredElsewhere.add(row.id);
          setElsewhere(new Set(answeredElsewhere));
          continue;
        }
        problem = error;
        refused.add(row.id);
        if (stopsSaving(error)) break;
        if (hasNoSuchMatch(error) && answer.transactionId)
          withoutMatch.set(row.id, answer.transactionId);
        isOutdated ||= hasChanged(error);
        continue;
      }
      done.add(row.id);
      setSaved(new Set(done));
    }
    const missed = answered.filter(
      ({row}) => !done.has(row.id) && !answeredElsewhere.has(row.id),
    ).length;
    const said = done.size > 0 ? `${countLabel(done.size, 'answer')} saved` : undefined;
    const forgetOnceLeft = () =>
      !isHere.current && onSaved(new Set([...done, ...answeredElsewhere]));
    if (missed === 0) {
      if (isHere.current && answeredElsewhere.size === 0) return onDone(latest, said);
      setSaving(false);
      setFinished({summary: latest});
      forgetOnceLeft();
      if (!isHere.current && said) notice(said, {id: noticeId});
      return;
    }
    if (withoutMatch.size > 0) onRefused(withoutMatch);
    if (isOutdated) await onChanged(answeredElsewhere);
    await pageLanded();
    setSaving(false);
    setSaved(new Set());
    setFailed(refused);
    const title = `Couldn't save ${countLabel(missed, 'answer')}`;
    report(problem, {
      said: withoutMatch.size === missed ? MATCH_GONE : `${title}. Try again.`,
      away: {title, description: 'Open the import to answer again.'},
    });
    onSaved(done);
    forgetOnceLeft();
  };

  const stateOf = (row: BankImportDoubtfulRow) => {
    const answer = answerTo(row, answers);
    if (saved.has(row.id)) return 'Saved';
    if (elsewhere.has(row.id)) return ALREADY_ANSWERED;
    if (answer && failed.has(row.id)) return 'Not saved';
    return answerWords(row, answer);
  };

  const roomOf = (row: BankImportDoubtfulRow) => [
    ...answerRoom(row),
    'Saved',
    'Not saved',
    ALREADY_ANSWERED,
  ];

  const buttonWords = () => {
    if (finished) return 'Back to the import';
    return answered.length === 0 ? 'Save answers' : `Save ${countLabel(answered.length, 'answer')}`;
  };

  return (
    <ImportFrame
      title='Save your answers'
      description='Check your answers before you save them.'
      body={
        <>
          <RowList label='Your answers'>
            {rows.slice(0, shown).map((row, index) => (
              <li key={row.id}>
                <Row
                  look='wrapped'
                  title={fileRowName(row.row)}
                  detail={
                    <FigureRoom longest={{text: amountOf(row.row)}}>
                      <MoneyWords size='detail'>
                        {`${formatBankTransactionCompactDate(fileRowDate(row.row))} · ${amountOf(row.row)}`}
                      </MoneyWords>
                    </FigureRoom>
                  }
                  value={
                    <span
                      className={cn(
                        'text-right text-detail',
                        stateOf(row) === 'Not saved' ? 'text-negative' : 'text-ink-soft',
                      )}
                    >
                      <HoldRoom as='text' room={roomOf(row)}>
                        {stateOf(row)}
                      </HoldRoom>
                    </span>
                  }
                  aria-disabled={locked || elsewhere.has(row.id) || undefined}
                  onClick={() => !locked && !elsewhere.has(row.id) && onQuestion(index + 1)}
                />
              </li>
            ))}
          </RowList>
          {left > 0 && left < rows.length && (
            <p className='pt-2 font-text text-detail text-ink-quiet'>
              {formatCount(left)} left for later
            </p>
          )}
          <p role='status' className='sr-only'>
            {saving && saved.size === 0
              ? 'Saving…'
              : saved.size > 0 && `${countLabel(saved.size, 'answer')} saved`}
          </p>
          <LoadedListEnd shown={shown} total={rows.length} onMore={showMore} />
        </>
      }
      foot={
        <>
          <StepAction
            message={failure.failed ? {kind: 'failure', text: failure.inPlace.text} : null}
            room={failure.inPlace.room}
          >
            <Button
              locked={answered.length === 0 && !finished}
              busy={saving}
              busyLabel='Saving…'
              failed={failure.failed && answered.length > 0}
              onClick={() => (finished ? onDone(finished.summary) : void save())}
            >
              {buttonWords()}
            </Button>
          </StepAction>
          <div
            className={cn(
              'flex w-full items-center justify-between gap-4',
              finished && 'invisible',
            )}
          >
            <Button variant='text' locked={saving} onClick={onPrevious}>
              Previous
            </Button>
            <Button variant='text' locked={saving} onClick={onLater}>
              Check later
            </Button>
          </div>
        </>
      }
    />
  );
}
