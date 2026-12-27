import {OTHER_BANK_ID} from '@wisp/contracts';
import {FileCheck, LoaderCircle} from 'lucide-react';
import {type ComponentProps, useState} from 'react';

import {Button} from '@/components/core/button';
import {DropArea} from '@/components/core/drop-area';
import {StepPanel} from '@/components/core/step-panel';
import {useWide} from '@/components/core/use-wide';
import {bankShortName} from '@/features/banking/utils/listed-banks';

import {formatFileSize, plural, readingWords} from '../utils/import-format';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {type RefusalCode, type ShownFailure} from '../utils/refusal-copy';
import {useCanDropFiles} from './drop-files';
import {ExportSteps, FileHints} from './export-steps';
import {FileList, FileName} from './file-choice';
import {ChosenFiles, FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportProblem} from './import-failure';
import {ImportFrame} from './import-frame';
import {SupportedFiles} from './supported-files';
import {useFileChoice} from './use-file-choice';
import {type ImportStep} from './use-file-import';

const KEPT = 'Wisp saves the transactions, not the file.';
const NAMES_THE_FILES: readonly RefusalCode[] = ['unsupported_format', 'layout_limit_reached'];
const READ_BY_OTHER_FORMATS: readonly RefusalCode[] = [
  'unsupported_format',
  'pdf_not_supported',
  'legacy_xls_not_supported',
];

type Refused = Extract<ShownFailure, {kind: 'refused'}>;

const namesTheFiles = (failure: ShownFailure | null | undefined) =>
  failure?.kind === 'refused' && NAMES_THE_FILES.includes(failure.code);

const ReadTitle = ({files}: {files: readonly File[]}) =>
  files.length === 1 ? <FileName name={files[0].name} /> : plural(files.length, 'file');

const readHint = (files: readonly File[]) =>
  files.length === 1
    ? `${readingWords(files)} · ${formatFileSize(files[0].size)}`
    : readingWords(files);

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
  const isReading = step.kind === 'reading';
  const shown = isReading ? step.from : step;
  const failure = shown?.failure;
  const files = shown?.files ?? [];
  const reads = readingWords(step.files);
  const wide = useWide();
  const canDrop = useCanDropFiles();
  const {input, browse, over, dropTarget} = useFileChoice({
    onFiles: (chosen) => !isReading && onFiles(chosen),
    onFolderUnread,
  });
  const [opened, setOpened] = useState<boolean>();
  const fold = {shown: opened ?? namesTheFiles(failure), onShownChange: setOpened};
  const bank = pickedBank(bankId);
  const dropHint = canDrop ? 'Drop here or browse' : undefined;
  const readsAgain = isReading && step.files === files;
  const readsOther = isReading && !readsAgain;
  const again = {
    busy: readsAgain,
    busyLabel: reads,
    locked: readsOther,
    onClick: () => onFiles(files),
  };
  const other = {busy: readsOther, busyLabel: reads, locked: readsAgain, onClick: browse};
  const instead = readsOther && (
    <>
      <LoaderCircle
        aria-hidden
        className='mb-2.5 size-6 icon-stroke text-action motion-safe:animate-spin'
      />
      <p className='text-nav-title text-ink'>{reads}</p>
      <div className='mt-1'>
        <FileWords files={step.files} />
      </div>
    </>
  );

  const problem = failure && (
    <ImportProblem
      failure={failure}
      files={files}
      refused={shown.refused ?? files.map(({name}) => name)}
      over={over}
      instead={instead}
      actions={
        <ProblemActions
          failure={failure}
          canRetry={files.length > 0}
          bankId={bankId}
          again={again}
          other={other}
          locked={isReading}
          onMapColumns={onMapColumns}
          onTellUs={onTellUs}
        />
      }
    />
  );
  const chosen = files.length > 0 && (
    <StepPanel
      icon={<FileCheck />}
      title={files.length === 1 ? 'Chosen file' : 'Chosen files'}
      over={over}
      instead={instead}
      actions={
        <>
          <Button {...again}>Import</Button>
          <ChooseAnother asText {...other} />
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
        title={isReading ? <ReadTitle files={step.files} /> : 'Choose files'}
        hint={isReading ? readHint(step.files) : dropHint}
        over={over}
        onClick={browse}
      />
      <div className='pt-3 font-text text-detail text-pretty text-ink-quiet'>{KEPT}</div>
    </>
  );

  const chosenFiles = isReading && step.files.length > 1 && (
    <div className='pt-3'>
      <ChosenFiles files={step.files} />
    </div>
  );

  return (
    <ImportFrame
      title={titleOf(bankId)}
      art={<ImportBankMark large bank={bank} />}
      side={
        (panel || area) && (
          <div {...dropTarget}>
            {panel || area}
            {wide && chosenFiles}
            <span role='status' className='sr-only font-text'>
              {isReading && reads}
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
          {!wide && chosenFiles}
        </>
      }
      foot={
        !panel &&
        !area && (
          <>
            <div className='flex max-w-full justify-center text-center font-text text-detail text-balance text-ink-quiet'>
              {isReading ? <FileWords files={step.files} /> : KEPT}
            </div>
            <Button busy={isReading} busyLabel={reads} onClick={browse}>
              Choose file
            </Button>
          </>
        )
      }
    />
  );
}

type ReadAction = Pick<ComponentProps<typeof Button>, 'busy' | 'busyLabel' | 'locked' | 'onClick'>;

function ChooseAnother({asText, ...action}: ReadAction & {asText: boolean}) {
  const words = 'Choose another file';
  if (!asText) return <Button {...action}>{words}</Button>;
  return (
    <Button variant='text' waitsAt='middle' {...action}>
      {words}
    </Button>
  );
}

function ProblemActions({
  failure,
  canRetry,
  bankId,
  again,
  other,
  locked,
  onMapColumns,
  onTellUs,
}: {
  failure: ShownFailure;
  canRetry: boolean;
  bankId: PickedBankId;
  again: ReadAction;
  other: ReadAction;
  locked: boolean;
  onMapColumns: (failure: Refused) => void;
  onTellUs: () => void;
}) {
  const refused = failure.kind === 'refused' ? failure : null;
  const mappable = canRetry && refused?.mapFile ? refused : null;
  return (
    <>
      {mappable && (
        <Button locked={locked} onClick={() => onMapColumns(mappable)}>
          Work out the columns
        </Button>
      )}
      {canRetry && !mappable && <Button {...again}>Try again</Button>}
      <ChooseAnother asText={canRetry} {...other} />
      {refused && (mappable || cannotReadBank(refused, bankId)) && (
        <Button variant='text' locked={locked} onClick={onTellUs}>
          Tell us your bank
        </Button>
      )}
    </>
  );
}

const cannotReadBank = (failure: Refused, bankId: PickedBankId) =>
  failure.code === 'layout_not_mappable' ||
  failure.code === 'layout_discarded' ||
  (failure.code === 'layout_unknown' && failure.mapFile === null) ||
  (READ_BY_OTHER_FORMATS.includes(failure.code) && pickedBank(bankId)?.status !== 'verified');
