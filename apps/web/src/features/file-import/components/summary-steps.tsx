import type {BankImportSummary} from '@wisp/contracts';
import {Check} from 'lucide-react';

import {Button} from '@/components/core/button';
import {CountStrip} from '@/components/core/count-strip';
import {FailedLoad} from '@/components/core/failed-load';
import {Mark} from '@/components/core/mark';
import {RowLine} from '@/components/core/row';
import {StepAction} from '@/components/core/step-form';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useFreshAnswer} from '@/hooks/use-fresh-answer';
import {useMounted} from '@/hooks/use-mounted';
import {doneWords} from '@/utils/place-name';

import {bankImportsQueryOptions, useBankImports} from '../api/use-bank-imports';
import {formatDateRange, summaryLine, summaryTitle} from '../utils/import-format';
import type {ImportStep, LeftList} from '../utils/import-step';
import {countsIn} from '../utils/preview-counts';
import {ImportFrame} from './import-frame';
import {ImportSummaryBody} from './import-summary';
import {LoadingImport} from './opening-import';
import {REMOVE_FAILED, removalOf, useRemoveImport} from './use-remove-import';
import {useSummaryReads} from './use-summary-reads';

export function SummaryStep({
  summary,
  leftList,
  originName,
  onStep,
  onImport,
  onClose,
}: {
  summary: BankImportSummary;
  leftList: LeftList | null;
  originName: string;
  onStep: (step: ImportStep) => void;
  onImport: () => void;
  onClose: () => void;
}) {
  const {isWaiting, ...reads} = useSummaryReads(summary);
  const counts = countsIn({...summary, rowsNotInBank: 0});
  const range = formatDateRange(summary.dateFrom, summary.dateTo);
  return (
    <ImportFrame
      title={summaryTitle(summary)}
      art={<Mark size='way' tone='var(--color-positive)' icon={<Check />} />}
      description={
        <>
          <span className='block'>{summaryLine(summary)}</span>
          {range && <span className='block tabular-nums'>{range}</span>}
        </>
      }
      side={counts.length > 1 && <CountStrip counts={counts} />}
      body={
        isWaiting ? (
          <LoadingImport />
        ) : (
          <ImportSummaryBody
            key={summary.id}
            summary={summary}
            {...reads}
            leftList={leftList}
            onRows={() => onStep({kind: 'listed', summary})}
            onNeverSent={(list) => onStep({kind: 'neverSent', summary, list})}
            onReview={() => onStep({kind: 'review', summary, at: 1, answers: {}})}
            onImport={onImport}
          />
        )
      }
      foot={
        !isWaiting && (
          <>
            <Button onClick={onClose}>{doneWords(originName)}</Button>
            <Button variant='text' onClick={() => onStep({kind: 'remove', summary})}>
              Delete import
            </Button>
          </>
        )
      }
    />
  );
}

export function RemoveStep({
  summary,
  onCancel,
  onRemoved,
}: {
  summary: BankImportSummary;
  onCancel: () => void;
  onRemoved: () => void;
}) {
  const {remove, isPending} = useRemoveImport();
  const isHere = useMounted();
  const failure = useFailureInPlace(REMOVE_FAILED);
  const asking = {open: true, sending: isPending};
  const {answer, failure: readFailure} = useFreshAnswer(useBankImports(), {
    queryKey: bankImportsQueryOptions.queryKey,
    ...asking,
  });
  const {bankConnections, ...read} = useGetAllBankConnections();
  const {answer: connections, failure: accountsFailure} = useFreshAnswer(
    {...read, data: bankConnections},
    {queryKey: bankConnectionsQueryOptions.queryKey, ...asking},
  );
  const listed = connections && answer?.find(({id}) => id === summary.id);
  const {description, accounts} = removalOf(listed, connections);

  const confirm = async () => {
    const report = failure.attempt();
    try {
      const tell = await remove(summary);
      if (isHere.current) onRemoved();
      tell();
    } catch (error) {
      report(error);
    }
  };

  return (
    <ImportFrame
      title='Delete this import?'
      description={description}
      body={
        <>
          {readFailure && (
            <FailedLoad size='line' title="Couldn't load your imports" failure={readFailure} />
          )}
          {accountsFailure && (
            <FailedLoad size='line' title="Couldn't load your accounts" failure={accountsFailure} />
          )}
          {accounts.length > 0 && (
            <ul aria-label='Deleted too' className='divide-y divide-rule'>
              {accounts.map(({id, name}) => (
                <li key={id}>
                  <RowLine
                    look='wrapped'
                    title={name}
                    value={<span className='text-detail text-ink-soft'>Deleted too</span>}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      }
      foot={
        <>
          <StepAction
            message={failure.failed ? {kind: 'failure', text: failure.inPlace.text} : null}
            room={failure.inPlace.room}
          >
            <Button
              variant='negative'
              busy={isPending}
              busyLabel='Deleting…'
              disabled={listed === undefined && !isPending}
              failed={failure.failed}
              onClick={() => void confirm()}
            >
              Delete import
            </Button>
          </StepAction>
          <Button variant='text' locked={isPending} onClick={onCancel}>
            Keep import
          </Button>
        </>
      }
    />
  );
}
