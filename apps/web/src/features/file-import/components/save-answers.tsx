import {
  BANK_IMPORT_REQUEST_ERROR_MESSAGES,
  type BankImportDoubtfulRow,
  type BankImportSummary,
} from '@wisp/contracts';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {FigureRoom, MoneyWords} from '@/components/core/figure';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {LoadedListEnd} from '@/components/core/list-end';
import {notice} from '@/components/core/notice';
import {Row} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useOwnGrownList} from '@/hooks/use-grown-list';
import {useMounted} from '@/hooks/use-mounted';
import {HttpError, NetworkError, SessionChangedError, errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';

import {useResolveDoubtfulRow} from '../api/use-bank-import-doubtful-rows';
import {
  type DuplicateAnswers,
  amountOf,
  answerTo,
  answerWords,
  fileRowDate,
  fileRowName,
} from '../utils/duplicate-answers';
import {formatCount, plural} from '../utils/import-format';
import {ImportFrame} from './import-frame';

const hasNoSuchMatch = (error: unknown) => errorCode(error, ['not_a_candidate']) !== undefined;

const hasChanged = (error: unknown) =>
  hasNoSuchMatch(error) || (error instanceof HttpError && [404, 409].includes(error.status));

const stopsSaving = (error: unknown) =>
  error instanceof NetworkError ||
  (error instanceof HttpError && [401, 429].includes(error.status));

const ALREADY_ANSWERED = 'Already answered';
const FINAL = "You can't change an answer afterwards.";

export function SaveAnswers({
  summary,
  rows,
  answers,
  onQuestion,
  onSaved,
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
  onChanged: () => Promise<unknown>;
  onDone: (summary: BankImportSummary) => void;
  onPrevious: () => void;
  onLater: () => void;
}) {
  const {resolveDoubtfulRow} = useResolveDoubtfulRow();
  const isHere = useMounted();
  const {count: shown, showMore} = useOwnGrownList(`answers ${summary.id}`);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [elsewhere, setElsewhere] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const answered = rows.flatMap((row) => {
    const answer = answerTo(row, answers);
    return answer ? [{row, answer}] : [];
  });
  const noticeId = `bank-import-answers-${summary.id}`;
  const failure = useFailureInPlace(`Couldn't save ${plural(rows.length, 'answer')}. Try again.`, {
    toastId: noticeId,
  });
  const left = rows.length - answered.length;

  const save = async () => {
    const report = failure.attempt();
    setSaving(true);
    setFailed(new Set());
    const done = new Set<string>();
    const answeredElsewhere = new Set<string>();
    const refused = new Set<string>();
    let withoutMatch = 0;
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
        if (hasNoSuchMatch(error)) withoutMatch += 1;
        isOutdated ||= hasChanged(error);
        continue;
      }
      done.add(row.id);
      setSaved(new Set(done));
    }
    const settled = new Set([...done, ...answeredElsewhere]);
    const missed = answered.length - settled.size;
    if (missed === 0) {
      if (isHere.current) return onDone(latest);
      onSaved(settled);
      if (done.size > 0) notice(`${plural(done.size, 'answer')} saved`, {id: noticeId});
      return;
    }
    if (isOutdated) await onChanged();
    setSaving(false);
    setSaved(new Set());
    setElsewhere(new Set());
    setFailed(refused);
    const title = `Couldn't save ${plural(missed, 'answer')}`;
    report(problem, {
      said:
        withoutMatch === missed
          ? BANK_IMPORT_REQUEST_ERROR_MESSAGES.not_a_candidate
          : `${title}. Try again.`,
      away: {title, description: 'Open the import to answer again.'},
    });
    onSaved(settled);
  };

  const stateOf = (row: BankImportDoubtfulRow) => {
    const answer = answerTo(row, answers);
    if (saved.has(row.id)) return 'Saved';
    if (elsewhere.has(row.id)) return ALREADY_ANSWERED;
    if (answer && failed.has(row.id)) return 'Not saved';
    return answerWords(row, answer);
  };

  const roomOf = (row: BankImportDoubtfulRow) => {
    const answer = answerTo(row, answers);
    return answer ? [answerWords(row, answer), 'Saved', 'Not saved', ALREADY_ANSWERED] : [];
  };

  return (
    <ImportFrame
      title='Save your answers'
      description='Nothing changes until you save.'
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
                  aria-disabled={saving || undefined}
                  onClick={() => !saving && onQuestion(index + 1)}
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
            {saving && (saved.size > 0 ? `${plural(saved.size, 'answer')} saved` : 'Saving…')}
          </p>
          <LoadedListEnd shown={shown} total={rows.length} onMore={showMore} />
        </>
      }
      holdsFoot
      foot={
        <>
          <Button
            disabled={answered.length === 0}
            busy={saving}
            busyLabel='Saving…'
            failed={failure.failed && answered.length > 0}
            onClick={() => void save()}
          >
            {answered.length === 0 ? 'Save answers' : `Save ${plural(answered.length, 'answer')}`}
          </Button>
          <div className='w-full text-center text-detail text-balance text-ink-quiet'>
            <FailingLine failure={failure.inPlace}>{FINAL}</FailingLine>
          </div>
          <div className='flex w-full items-center justify-between gap-4'>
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
