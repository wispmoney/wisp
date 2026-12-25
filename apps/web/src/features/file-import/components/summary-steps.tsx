import type {BankImportSummary} from '@wisp/contracts';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {useMounted} from '@/hooks/use-mounted';

import {possibleDuplicates, summaryTitle} from '../utils/import-format';
import {ImportFrame} from './import-frame';
import {ImportSummaryBody} from './import-summary';
import {type ImportStep} from './use-file-import';
import {useRemoveImport} from './use-remove-import';

export function SummaryStep({
  summary,
  onStep,
  onImport,
  onClose,
}: {
  summary: BankImportSummary;
  onStep: (step: ImportStep) => void;
  onImport: () => void;
  onClose: () => void;
}) {
  const review = summary.rowsDoubtful > 0;
  return (
    <ImportFrame
      title={summaryTitle(summary)}
      body={<ImportSummaryBody key={summary.id} summary={summary} onImport={onImport} />}
      footer={
        <>
          <Button
            variant='destructiveGhost'
            onClick={() => onStep({kind: 'remove', summary})}
            className='order-3 wide:order-1 wide:mr-auto wide:-ml-4'
          >
            Remove import
          </Button>
          <Button
            variant={review ? 'outline' : 'default'}
            onClick={onClose}
            className='order-2 wide:order-2'
          >
            Done
          </Button>
          {review && (
            <Button
              onClick={() => onStep({kind: 'review', summary, count: summary.rowsDoubtful})}
              className='order-1 wide:order-3'
            >
              Review {possibleDuplicates(summary.rowsDoubtful)}
            </Button>
          )}
        </>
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
  const {remove, describe, isPending} = useRemoveImport();
  const isHere = useMounted();
  return (
    <ImportFrame
      title='Remove this import?'
      description={describe(summary)}
      body={null}
      footer={
        <>
          <Button
            variant='outline'
            onClick={onCancel}
            disabled={isPending}
            className='order-2 wide:order-1'
          >
            Cancel
          </Button>
          <Button
            variant='destructive'
            disabled={isPending}
            onClick={() =>
              void remove(summary).then((removed) => removed && isHere.current && onRemoved())
            }
            className='order-1 wide:order-2'
          >
            {isPending ? <PendingLabel>Removing…</PendingLabel> : 'Remove import'}
          </Button>
        </>
      }
    />
  );
}
