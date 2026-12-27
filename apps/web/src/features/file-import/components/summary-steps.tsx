import type {BankImportSummary} from '@wisp/contracts';
import {Check} from 'lucide-react';
import {useEffect} from 'react';

import {Button} from '@/components/core/button';
import {CountStrip} from '@/components/core/count-strip';
import {FailingLine} from '@/components/core/gives-way';
import {Mark} from '@/components/core/mark';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useMounted} from '@/hooks/use-mounted';

import {useBankImportDecidedRows} from '../api/use-bank-import-doubtful-rows';
import {formatDateRange, summaryLine, summaryTitle} from '../utils/import-format';
import {countsIn} from '../utils/preview-counts';
import {ImportFrame} from './import-frame';
import {ImportSummaryBody} from './import-summary';
import {LoadingImport} from './opening-import';
import {type ImportStep} from './use-file-import';
import {REMOVE_FAILED, useRemoveImport} from './use-remove-import';

export function SummaryStep({
  summary,
  originName,
  onStep,
  onImport,
  onClose,
}: {
  summary: BankImportSummary;
  originName: string;
  onStep: (step: ImportStep) => void;
  onImport: () => void;
  onClose: () => void;
}) {
  const matches = useBankImportDecidedRows(summary.id);
  const counts = countsIn({...summary, rowsNotInBank: 0});
  const range = formatDateRange(summary.dateFrom, summary.dateTo);
  return (
    <ImportFrame
      title={summaryTitle(summary)}
      art={<Mark size='way' tone='var(--color-positive)' icon={<Check />} />}
      description={
        <>
          {counts.length < 2 && <span className='block'>{summaryLine(summary)}</span>}
          {range && <span className='block tabular-nums'>{range}</span>}
        </>
      }
      side={counts.length > 1 && <CountStrip counts={counts} />}
      body={
        matches.isAwaited ? (
          <LoadingImport />
        ) : (
          <ImportSummaryBody
            key={summary.id}
            summary={summary}
            matches={matches}
            onReview={() => onStep({kind: 'review', summary, at: 1, answers: {}})}
            onImport={onImport}
          />
        )
      }
      foot={
        !matches.isAwaited && (
          <>
            <Button onClick={onClose}>
              {originName === 'Home' ? 'Go to Home' : `Back to ${originName}`}
            </Button>
            <Button variant='text' onClick={() => onStep({kind: 'remove', summary})}>
              Remove import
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
  const {remove, describe, removedWith, isPending} = useRemoveImport();
  const isHere = useMounted();
  const failure = useFailureReport(REMOVE_FAILED);
  const {trackShown} = failure;
  useEffect(() => trackShown(true), [trackShown]);
  const {accounts, reminder} = removedWith(summary);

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
      title='Remove this import?'
      description={describe(summary)}
      body={
        accounts.length > 0 && (
          <>
            <ul aria-label='Removed too' className='divide-y divide-rule'>
              {accounts.map(({id, name}) => (
                <li key={id} className='flex items-baseline justify-between gap-4 py-3.5'>
                  <span className='min-w-0 text-row wrap-anywhere text-ink'>{name}</span>
                  <span className='shrink-0 text-detail text-ink-soft'>Removed too</span>
                </li>
              ))}
            </ul>
            {reminder && <p className='pt-3 text-copy text-ink-quiet'>{reminder}</p>}
          </>
        )
      }
      foot={
        <>
          <Button
            variant='negative'
            busy={isPending}
            busyLabel='Removing…'
            failed={failure.failed}
            onClick={() => void confirm()}
          >
            Remove import
          </Button>
          <div className='w-full text-center text-detail text-balance text-ink-quiet'>
            <FailingLine failure={failure.inPlace}>
              This can&apos;t be undone, but you can import{' '}
              {summary.filesCount === 1 ? 'the file' : 'the files'} again.
            </FailingLine>
          </div>
          <Button variant='text' locked={isPending} onClick={onCancel}>
            Keep import
          </Button>
        </>
      }
    />
  );
}
