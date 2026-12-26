import {Button} from '@/components/ui/button';

import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {type ImportFailure} from '../utils/refusal-copy';
import {BankExportSteps} from './bank-picker';
import {FileChoice, FileList} from './file-choice';
import {FirstImportAiNotice} from './first-import-ai-notice';
import {FailureAlert} from './import-failure';
import {ImportFrame} from './import-frame';
import {type ImportStep} from './use-file-import';

export function ChooseStep({
  step,
  bankId,
  onChangeBank,
  onFiles,
  onMapColumns,
  onTellUs,
}: {
  step: Extract<ImportStep, {kind: 'choose'}>;
  bankId: PickedBankId;
  onChangeBank?: () => void;
  onFiles: (files: File[]) => void;
  onMapColumns: (
    failure: Extract<ImportStep, {kind: 'choose'}>['failure'] & {kind: 'refused'},
  ) => void;
  onTellUs: () => void;
}) {
  const {failure, files} = step;
  const mappable = failure?.kind === 'refused' && failure.mapFile !== null ? failure : null;
  const tellUs = failure?.kind === 'refused' && cannotReadBank(failure, bankId);
  const footer = () => {
    if (mappable && files.length > 0)
      return <Button onClick={() => onMapColumns(mappable)}>Work out the columns</Button>;
    if (files.length > 0) return <Button onClick={() => onFiles(files)}>Import</Button>;
    return (
      tellUs && (
        <Button variant='outline' onClick={onTellUs}>
          Tell us your bank
        </Button>
      )
    );
  };
  return (
    <ImportFrame
      title='Import a file'
      body={
        <div className='grid grid-cols-1 gap-4'>
          {failure && <FailureAlert failure={failure} onRetry={() => onFiles(files)} />}
          {step.lost && (
            <p role='status' className='text-copy text-pretty text-ink-soft'>
              Choose your file again. The page reloaded, and chosen files aren&apos;t kept.
            </p>
          )}
          {bankId && <BankExportSteps bankId={bankId} onChange={onChangeBank} />}
          {files.length > 0 && <FileList files={files} />}
          <FileChoice onFiles={onFiles} />
          {files.length === 0 && <FirstImportAiNotice />}
        </div>
      }
      footer={footer()}
    />
  );
}

const cannotReadBank = (failure: Extract<ImportFailure, {kind: 'refused'}>, bankId: PickedBankId) =>
  failure.code === 'layout_not_mappable' ||
  (failure.code === 'layout_unknown' && failure.mapFile === null) ||
  ((failure.code === 'pdf_not_supported' || failure.code === 'legacy_xls_not_supported') &&
    pickedBank(bankId)?.status !== 'verified');
