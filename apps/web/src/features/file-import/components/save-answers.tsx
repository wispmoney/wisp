import type {BankImportDoubtfulRow, BankImportSummary} from '@wisp/contracts';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {LoadedListEnd} from '@/components/core/list-end';
import {notice} from '@/components/core/notice';
import {Row} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {ROWS_AT_ONCE} from '@/hooks/use-grown-list';
import {useMounted} from '@/hooks/use-mounted';
import {HttpError, NetworkError} from '@/utils/api';
import {cn} from '@/utils/cn';
import {saveFailureText} from '@/utils/save-failure';

import {useMatchesInTime, useResolveDoubtfulRow} from '../api/use-bank-import-doubtful-rows';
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
  importId,
  rows,
  answers,
  onQuestion,
  onSaved,
  onGone,
  onDone,
  onPrevious,
}: {
  importId: string;
  rows: readonly BankImportDoubtfulRow[];
  answers: DuplicateAnswers;
  onQuestion: (at: number) => void;
  onSaved: (rowIds: ReadonlySet<string>) => void;
  onGone: () => void;
  onDone: (summary: BankImportSummary) => void;
  onPrevious: () => void;
}) {
  const {resolveDoubtfulRow} = useResolveDoubtfulRow();
  const matchesInTime = useMatchesInTime();
  const isHere = useMounted();
  const [shown, setShown] = useState(ROWS_AT_ONCE);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<string>();
  const answered = rows.flatMap((row) => {
    const answer = answerTo(row, answers);
    return answer ? [{row, answer}] : [];
  });

  const save = async () => {
    setSaving(true);
    setFailure(undefined);
    setFailed(new Set());
    const done = new Set<string>();
    const refused = new Set<string>();
    let latest: BankImportSummary | null = null;
    let stopped: unknown;
    let hasGone = false;
    // apps/web/docs/file-import.md, "File import screens": answers save one at a time.
    for (const {row, answer} of answered) {
      try {
        latest = await resolveDoubtfulRow({importId, rowId: row.id, ...answer});
        done.add(row.id);
        setSaved(new Set(done));
      } catch (error) {
        if (stopsSaving(error)) {
          stopped = error;
          break;
        }
        refused.add(row.id);
        hasGone ||= isGone(error);
      }
    }
    const missed = answered.length - done.size;
    const id = `bank-import-answers-${importId}`;
    if (latest && missed === 0) {
      await matchesInTime(importId);
      notice(`${plural(done.size, 'answer')} saved`, {id});
      if (isHere.current) onDone(latest);
      return;
    }
    if (!isHere.current)
      return notice.failure(`Couldn't save ${plural(missed, 'answer')}`, {
        description: 'Open the import to answer again.',
        id,
      });
    setSaving(false);
    setSaved(new Set());
    setFailed(refused);
    const left = `Couldn't save ${plural(missed, 'answer')}. Try again.`;
    setFailure(stopped === undefined ? left : saveFailureText(stopped, left));
    onSaved(done);
    if (hasGone) onGone();
  };

  const stateOf = (row: BankImportDoubtfulRow) => {
    if (saved.has(row.id)) return 'Saved';
    if (failed.has(row.id)) return "Couldn't save this answer";
    return answerWords(row, answerTo(row, answers));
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
                  detail={`${dayWords(fileRowDate(row.row))} · ${amountOf(row.row)}`}
                  value={
                    <span
                      className={cn(
                        'text-detail',
                        failed.has(row.id) ? 'text-negative' : 'text-ink-soft',
                      )}
                    >
                      {stateOf(row)}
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
      foot={
        <>
          <Button
            disabled={answered.length === 0}
            busy={saving}
            busyLabel='Saving…'
            failed={failure !== undefined}
            onClick={() => void save()}
          >
            {answered.length === 0 ? 'Save answers' : `Save ${plural(answered.length, 'answer')}`}
          </Button>
          <div className='w-full text-center text-detail text-balance text-ink-quiet'>
            <FailingLine failure={{text: failure, room: [FINAL]}}>{FINAL}</FailingLine>
          </div>
          <Button variant='text' locked={saving} onClick={onPrevious}>
            Previous
          </Button>
        </>
      }
    />
  );
}
