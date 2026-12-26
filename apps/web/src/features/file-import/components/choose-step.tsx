import {OTHER_BANK_ID} from '@wisp/contracts';
import {FileCheck} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {DropArea} from '@/components/core/drop-area';
import {StepPanel} from '@/components/core/step-panel';
import {useWide} from '@/components/core/use-wide';
import {bankShortName} from '@/features/banking/utils/listed-banks';

import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {type RefusalCode, type ShownFailure} from '../utils/refusal-copy';
import {SUPPORTED_FILES} from '../utils/supported-files';
import {useCanDropFiles} from './drop-files';
import {ExportSteps, FileHints} from './export-steps';
import {FileList, FileName} from './file-choice';
import {ImportBankMark} from './import-bank-mark';
import {ImportProblem} from './import-failure';
import {ImportFrame} from './import-frame';
import {SupportedFiles} from './supported-files';
import {useFileChoice} from './use-file-choice';
import {type ImportStep} from './use-file-import';

const KEPT = 'Wisp saves the transactions, not the file.';
const NAMES_THE_FILES: readonly RefusalCode[] = ['unsupported_format', 'layout_limit_reached'];

type Refused = Extract<ShownFailure, {kind: 'refused'}>;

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
  onFolderUnread,
  onMapColumns,
  onTellUs,
}: {
  step: Extract<ImportStep, {kind: 'choose' | 'reading'}>;
  bankId: PickedBankId;
  onChangeBank?: () => void;
  onFiles: (files: File[]) => void;
  onFolderUnread: () => void;
  onMapColumns: (failure: Refused) => void;
  onTellUs: () => void;
}) {
  const {files} = step;
  const isReading = step.kind === 'reading';
  const failure = step.kind === 'choose' ? step.failure : null;
  const wide = useWide();
  const canDrop = useCanDropFiles();
  const {input, browse, over, dropTarget} = useFileChoice({
    onFiles: (chosen) => !isReading && onFiles(chosen),
    onFolderUnread,
  });
  const [showsSupported, setShowsSupported] = useState(false);
  const supported = useRef<HTMLButtonElement>(null);
  const fold = {ref: supported, shown: showsSupported, onShownChange: setShowsSupported};
  const bank = pickedBank(bankId);
  const shownName =
    files.length === 1 ? <FileName name={files[0].name} /> : `${files.length} files`;
  const dropHint = canDrop ? 'Drop here or browse' : undefined;
  const readingWords = files.length === 1 ? 'Reading your file' : 'Reading your files';

  const problem = failure && (
    <ImportProblem
      failure={failure}
      names={(step.kind === 'choose' && step.refused) || files.map(({name}) => name)}
      kept={files.length > 0 ? 'files' : null}
      over={over}
      actions={
        <ProblemActions
          failure={failure}
          canRetry={files.length > 0}
          bankId={bankId}
          onRetry={() => onFiles(files)}
          onMapColumns={onMapColumns}
          onChoose={browse}
          onTellUs={onTellUs}
          onSupported={() => {
            setShowsSupported(true);
            supported.current!.focus();
          }}
        />
      }
    />
  );
  const chosen = !isReading && files.length > 0 && (
    <StepPanel
      icon={<FileCheck />}
      title={files.length === 1 ? 'Chosen file' : 'Chosen files'}
      over={over}
      actions={
        <>
          <Button onClick={() => onFiles(files)}>Import</Button>
          <Button variant='text' onClick={browse}>
            Choose another file
          </Button>
        </>
      }
    >
      <FileList files={files} />
    </StepPanel>
  );
  const panel = problem || chosen;
  const area = (wide || canDrop) && (
    <>
      <DropArea
        busy={isReading}
        title={isReading ? shownName : 'Choose files'}
        hint={isReading ? readingWords : dropHint}
        over={over}
        onClick={browse}
      />
      <p className='pt-3 font-text text-detail text-pretty text-ink-quiet'>{KEPT}</p>
    </>
  );

  return (
    <ImportFrame
      title={titleOf(bankId)}
      art={<ImportBankMark large bank={bank} />}
      side={
        (panel || area) && (
          <div {...dropTarget}>
            {panel || area}
            <span role='status' className='sr-only font-text'>
              {isReading && readingWords}
            </span>
          </div>
        )
      }
      body={
        <>
          {input}
          {step.kind === 'choose' && step.lost && (
            <p role='status' className='pb-4 font-text text-copy text-pretty text-ink-soft'>
              Choose your file again. The page reloaded, and chosen files aren&apos;t kept.
            </p>
          )}
          {panel && !wide ? (
            <SupportedFiles fold={fold} />
          ) : (
            <>
              {bankId ? <ExportSteps bank={bank} fold={fold} /> : <FileHints fold={fold} />}
              {bankId && onChangeBank && (
                <div className='flex border-t border-rule'>
                  <Button variant='text' locked={isReading} onClick={onChangeBank}>
                    Change bank
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      }
      foot={
        !panel &&
        !area && (
          <>
            <p className='flex max-w-full justify-center text-center font-text text-detail text-balance text-ink-quiet'>
              {isReading ? shownName : KEPT}
            </p>
            <Button busy={isReading} busyLabel={readingWords} onClick={browse}>
              Choose file
            </Button>
          </>
        )
      }
    />
  );
}

function ProblemActions({
  failure,
  canRetry,
  bankId,
  onRetry,
  onMapColumns,
  onChoose,
  onTellUs,
  onSupported,
}: {
  failure: ShownFailure;
  canRetry: boolean;
  bankId: PickedBankId;
  onRetry: () => void;
  onMapColumns: (failure: Refused) => void;
  onChoose: () => void;
  onTellUs: () => void;
  onSupported: () => void;
}) {
  const refused = failure.kind === 'refused' ? failure : null;
  const mappable = canRetry && refused?.mapFile ? refused : null;
  const first = () => {
    if (mappable)
      return <Button onClick={() => onMapColumns(mappable)}>Work out the columns</Button>;
    return canRetry && <Button onClick={onRetry}>Try again</Button>;
  };
  return (
    <>
      {first()}
      <Button variant={canRetry ? 'text' : 'primary'} onClick={onChoose}>
        Choose another file
      </Button>
      {refused && (mappable || cannotReadBank(refused, bankId)) && (
        <Button variant='text' onClick={onTellUs}>
          Tell us your bank
        </Button>
      )}
      {refused && NAMES_THE_FILES.includes(refused.code) && (
        <Button variant='text' onClick={onSupported}>
          {SUPPORTED_FILES}
        </Button>
      )}
    </>
  );
}

const cannotReadBank = (failure: Refused, bankId: PickedBankId) =>
  failure.code === 'layout_not_mappable' ||
  (failure.code === 'layout_unknown' && failure.mapFile === null) ||
  ((failure.code === 'pdf_not_supported' || failure.code === 'legacy_xls_not_supported') &&
    pickedBank(bankId)?.status !== 'verified');
