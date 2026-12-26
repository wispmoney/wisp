import {OTHER_BANK_ID} from '@wisp/contracts';

import {Button, TextLink} from '@/components/core/button';
import {DropArea} from '@/components/core/drop-area';
import {useWide} from '@/components/core/use-wide';
import {bankShortName} from '@/features/banking/utils/listed-banks';

import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {type ImportFailure} from '../utils/refusal-copy';
import {useCanDropFiles} from './drop-files';
import {ExportSteps, FileHints} from './export-steps';
import {FileList} from './file-choice';
import {ImportBankMark} from './import-bank-mark';
import {FailureAlert} from './import-failure';
import {ImportFrame} from './import-frame';
import {useFileChoice} from './use-file-choice';
import {type ImportStep} from './use-file-import';

const KEPT = 'Wisp saves the transactions, not the file.';

function titleOf(bankId: PickedBankId) {
  const bank = pickedBank(bankId);
  if (bank) return `Get your file from ${bankShortName(bank)}`;
  return bankId === OTHER_BANK_ID ? 'Get your file from your bank' : 'Add your file';
}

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
  const wide = useWide();
  const canDrop = useCanDropFiles();
  const {input, browse, over, dropTarget} = useFileChoice(onFiles);
  const hasArea = wide || canDrop;
  const hasFiles = files.length > 0;
  const bank = pickedBank(bankId);
  const mappable = failure?.kind === 'refused' && failure.mapFile !== null ? failure : null;
  const tellUs = failure?.kind === 'refused' && cannotReadBank(failure, bankId);
  const next = () => {
    if (mappable && hasFiles)
      return <Button onClick={() => onMapColumns(mappable)}>Work out the columns</Button>;
    return hasFiles && <Button onClick={() => onFiles(files)}>Import</Button>;
  };
  return (
    <ImportFrame
      title={titleOf(bankId)}
      art={<ImportBankMark large bank={bank} />}
      side={
        hasArea && (
          <>
            <DropArea
              title='Choose files'
              hint={canDrop ? 'Drop here or browse' : undefined}
              over={over}
              onClick={browse}
              {...dropTarget}
            />
            <p className='pt-3 font-text text-detail text-pretty text-ink-quiet'>{KEPT}</p>
          </>
        )
      }
      body={
        <>
          {input}
          {(failure || step.lost || hasFiles) && (
            <div className='grid grid-cols-1 gap-4 pb-4'>
              {failure && <FailureAlert failure={failure} onRetry={() => onFiles(files)} />}
              {step.lost && (
                <p role='status' className='font-text text-copy text-pretty text-ink-soft'>
                  Choose your file again. The page reloaded, and chosen files aren&apos;t kept.
                </p>
              )}
              {hasFiles && <FileList files={files} />}
            </div>
          )}
          {bankId ? <ExportSteps bank={bank} /> : <FileHints />}
          {bankId && onChangeBank && (
            <div className='flex border-t border-rule'>
              <Button variant='text' onClick={onChangeBank}>
                Change bank
              </Button>
            </div>
          )}
        </>
      }
      foot={
        <>
          {next()}
          {!hasArea && (
            <>
              <p className='text-center font-text text-detail text-balance text-ink-quiet'>
                {KEPT}
              </p>
              <Button variant={hasFiles ? 'text' : 'primary'} onClick={browse}>
                Choose file
              </Button>
            </>
          )}
          {!hasFiles && tellUs && (
            <Button variant='text' onClick={onTellUs}>
              Tell us your bank
            </Button>
          )}
          <TextLink to='/'>I&apos;ll do this later</TextLink>
        </>
      }
    />
  );
}

const cannotReadBank = (failure: Extract<ImportFailure, {kind: 'refused'}>, bankId: PickedBankId) =>
  failure.code === 'layout_not_mappable' ||
  (failure.code === 'layout_unknown' && failure.mapFile === null) ||
  ((failure.code === 'pdf_not_supported' || failure.code === 'legacy_xls_not_supported') &&
    pickedBank(bankId)?.status !== 'verified');
