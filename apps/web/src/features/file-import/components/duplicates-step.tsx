import type {BankImportSummary} from '@wisp/contracts';
import {CheckCheck} from 'lucide-react';
import {useLayoutEffect, useRef} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';
import {StateBlock} from '@/components/core/state-block';
import {LoadingLabel} from '@/components/shared/loading';
import {useHeldFailure} from '@/hooks/use-held-failure';

import {
  useBankImportDoubtfulRows,
  useDropRefusedMatches,
  useForgetAnsweredRows,
  useRereadDoubtfulRows,
} from '../api/use-bank-import-doubtful-rows';
import {
  type DuplicateAnswers,
  answerTo,
  placeInRest,
  questionAfter,
} from '../utils/duplicate-answers';
import {DuplicateQuestion, LoadingDuplicate} from './duplicate-question';
import {ImportFrame} from './import-frame';
import {SaveAnswers} from './save-answers';
import {useKnownAccounts} from './use-known-accounts';

export function DuplicatesStep({
  summary,
  at,
  answers,
  onMove,
  onDone,
}: {
  summary: BankImportSummary;
  at: number;
  answers: DuplicateAnswers;
  onMove: (at: number, answers: DuplicateAnswers) => void;
  onDone: (summary: BankImportSummary, said?: string) => void;
}) {
  const forgetAnswered = useForgetAnsweredRows(summary.id);
  const dropRefused = useDropRefusedMatches(summary.id);
  const reread = useRereadDoubtfulRows(summary.id);
  const read = useBankImportDoubtfulRows(summary.id);
  const failure = useHeldFailure(read);
  const {known} = useKnownAccounts();
  const {data: rows} = read;
  const listed = useRef(rows);
  useLayoutEffect(() => {
    const was = listed.current;
    listed.current = rows;
    if (!was || !rows || at > was.length) return;
    const next = placeInRest(was, rows, at);
    if (next !== at) onMove(next, answers);
  }, [rows, at, answers, onMove]);
  const leave = () => onDone(summary);
  const back = (
    <Button variant='text' onClick={leave}>
      Check later
    </Button>
  );

  const opensAnswers = at > summary.rowsDoubtful;
  if (!rows && !failure && !opensAnswers) return <LoadingDuplicate onLater={leave} />;
  if (!rows)
    return (
      <ImportFrame
        title={opensAnswers ? 'Save your answers' : 'Is this the same transaction?'}
        body={
          failure ? (
            <FailedLoad title="Couldn't load the possible duplicates" failure={failure} />
          ) : (
            <div role='status'>
              <LoadingLabel>Loading possible duplicates…</LoadingLabel>
              <RowBones look='wrapped' marked={false} count={2} />
            </div>
          )
        }
        foot={failure && back}
      />
    );
  if (rows.length === 0)
    return (
      <ImportFrame
        title='Possible duplicates'
        body={
          <StateBlock
            icon={<CheckCheck />}
            title='No possible duplicates left'
            detail='Every transaction in this import has an answer.'
          />
        }
        foot={<Button onClick={leave}>Back to the import</Button>}
      />
    );

  const row = rows[at - 1];
  if (!row)
    return (
      <SaveAnswers
        summary={summary}
        rows={rows}
        answers={answers}
        onQuestion={(question) => onMove(question, answers)}
        onSaved={forgetAnswered}
        onRefused={dropRefused}
        onChanged={reread}
        onDone={onDone}
        onPrevious={() => onMove(rows.length, answers)}
        onLater={leave}
      />
    );
  return (
    <DuplicateQuestion
      row={row}
      answer={answerTo(row, answers)}
      at={at}
      total={rows.length}
      canSkip={rows.every(
        ({bankAccountId, importedTransactionId}) =>
          !importedTransactionId && known.get(bankAccountId)?.synced,
      )}
      onAnswer={(answer) => {
        const next = {...answers, [row.id]: answer};
        onMove(questionAfter(rows, next, at), next);
      }}
      onPrevious={() => onMove(at - 1, answers)}
      onLater={() =>
        rows.some((one) => answerTo(one, answers)) ? onMove(rows.length + 1, answers) : leave()
      }
    />
  );
}
