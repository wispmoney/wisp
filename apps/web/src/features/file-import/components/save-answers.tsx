import type {BankImportDoubtfulRow, BankImportSummary} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {FigureRoom, MoneyWords} from '@/components/core/figure';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {LoadedListEnd} from '@/components/core/list-end';
import {notice} from '@/components/core/notice';
import {Row} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {useFailureReport} from '@/hooks/use-failure-report';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {useMounted} from '@/hooks/use-mounted';
import {HttpError, NetworkError, SessionChangedError, errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';

import {useResolveDoubtfulRow} from '../api/use-bank-import-doubtful-rows';
import {
  type DuplicateAnswers,
  amountOf,
  answerTo,
  answerWords,
  dayWords,
  fileRowDate,
  fileRowName,
} from '../utils/duplicate-answers';
import {plural} from '../utils/import-format';
import {ImportFrame} from './import-frame';

const isGone = (error: unknown) => error instanceof HttpError && [404, 409].includes(error.status);

const stopsSaving = (error: unknown) =>
  error instanceof NetworkError ||
  (error instanceof HttpError && [401, 429].includes(error.status));

const FINAL = "You can't change an answer afterwards.";

export function SaveAnswers({
  summary,
  rows,
  answers,
  onQuestion,
  onSaved,
  onGone,
  onDone,
  onPrevious,
  onLater,
}: {
  summary: BankImportSummary;
  rows: readonly BankImportDoubtfulRow[];
  answers: DuplicateAnswers;
  onQuestion: (at: number) => void;
  onSaved: (rowIds: ReadonlySet<string>) => void;
  onGone: () => void;
  onDone: (summary: BankImportSummary) => void;
  onPrevious: () => void;
  onLater: () => void;
}) {
  const {resolveDoubtfulRow} = useResolveDoubtfulRow();
  const isHere = useMounted();
  const [shown, setShown] = useState(ROWS_AT_ONCE);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const answered = rows.flatMap((row) => {
    const answer = answerTo(row, answers);
    return answer ? [{row, answer}] : [];
  });
  const noticeId = `bank-import-answers-${summary.id}`;
  const failure = useFailureReport(`Couldn't save ${plural(rows.length, 'answer')}. Try again.`, {
    toastId: noticeId,
  });
  const {trackShown} = failure;
  useEffect(() => trackShown(true), [trackShown]);

  const save = async () => {
    const report = failure.attempt();
    setSaving(true);
    setFailed(new Set());
    const done = new Set<string>();
    const refused = new Set<string>();
    let latest = summary;
    let problem: unknown;
    let hasGone = false;
    // apps/web/docs/file-import.md, "File import screens": answers save one at a time.
    for (const {row, answer} of answered) {
      try {
        latest = await resolveDoubtfulRow({importId: summary.id, rowId: row.id, ...answer});
      } catch (error) {
        if (error instanceof SessionChangedError) return;
        if (!errorCode(error, ['row_answered'])) {
          problem = error;
          if (stopsSaving(error)) break;
          refused.add(row.id);
          hasGone ||= isGone(error);
          continue;
        }
      }
      done.add(row.id);
      setSaved(new Set(done));
    }
    const missed = answered.length - done.size;
    if (missed === 0) {
      if (isHere.current) return onDone(latest);
      onSaved(done);
      return notice(`${plural(done.size, 'answer')} saved`, {id: noticeId});
    }
    setSaving(false);
    setSaved(new Set());
    setFailed(refused);
    const title = `Couldn't save ${plural(missed, 'answer')}`;
    report(problem, {
      said: `${title}. Try again.`,
      away: {title, description: 'Open the import to answer again.'},
    });
    onSaved(done);
    if (hasGone) onGone();
  };

  const stateOf = (row: BankImportDoubtfulRow) => {
    if (saved.has(row.id)) return 'Saved';
    if (failed.has(row.id)) return 'Not saved';
    return answerWords(row, answerTo(row, answers));
  };

  const roomOf = (row: BankImportDoubtfulRow) => {
    const answer = answerTo(row, answers);
    return answer ? [answerWords(row, answer), 'Saved', 'Not saved'] : [];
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
                        {`${dayWords(fileRowDate(row.row))} · ${amountOf(row.row)}`}
                      </MoneyWords>
                    </FigureRoom>
                  }
                  value={
                    <span
                      className={cn(
                        'text-right text-detail',
                        failed.has(row.id) ? 'text-negative' : 'text-ink-soft',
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
          <LoadedListEnd
            shown={shown}
            total={rows.length}
            onMore={() => setShown(shown + ROWS_AT_ONCE)}
          />
        </>
      }
      holdsFoot
      foot={
        <>
          <Button
            disabled={answered.length === 0}
            busy={saving}
            busyLabel='Saving…'
            failed={failure.failed}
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
