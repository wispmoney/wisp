import {DEMO_ERROR_COPY, OTHER_BANK_ID, bankShortName} from '@wisp/contracts';
import {FileCheck} from 'lucide-react';
import {type ComponentProps, useState} from 'react';

import {Button} from '@/components/core/button';
import {DropArea} from '@/components/core/drop-area';
import {StepPanel} from '@/components/core/step-panel';
import {useWide} from '@/components/core/use-wide';
import {DemoSignUpButton} from '@/components/shared/demo-sign-up';
import {useLockedInDemo} from '@/hooks/use-current-account';
import {countLabel} from '@/utils/count-label';
import {dotted} from '@/utils/dotted';
import {onlyItem} from '@/utils/only-item';

import {useComputerLink} from '../api/use-computer-link';
import {isOnlyOnWebsite} from '../utils/export-ways';
import {formatFileSize, readingWords} from '../utils/import-format';
import type {ImportStep} from '../utils/import-step';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {type RefusalCode, type ShownFailure} from '../utils/refusal-copy';
import {ComputerLinkFirst, QuietComputerLink} from './computer-link';
import {useCanDropFiles} from './drop-files';
import {ExportSteps, FileHints} from './export-steps';
import {FileList, FileName} from './file-choice';
import {ChosenFiles, FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportProblem} from './import-failure';
import {ImportFrame} from './import-frame';
import {SupportedFiles} from './supported-files';
import {useFileChoice} from './use-file-choice';

const KEPT = 'Wisp saves the transactions, not the file.';
const KEPT_LINE =
  'flex max-w-full justify-center text-center font-text text-detail text-balance text-ink-quiet';
const DEMO_IMPORT = `${DEMO_ERROR_COPY.needs_real_account.title}. Sign\u00a0up\u00a0free and import your own file.`;
const NAMES_THE_FILES: readonly RefusalCode[] = ['unsupported_format', 'layout_limit_reached'];
const READ_BY_OTHER_FORMATS: readonly RefusalCode[] = [
  'unsupported_format',
  'pdf_not_supported',
  'legacy_xls_not_supported',
];

type Refused = Extract<ShownFailure, {kind: 'refused'}>;

const namesTheFiles = (failure: ShownFailure | null | undefined) =>
  failure?.kind === 'refused' && NAMES_THE_FILES.includes(failure.code);

function ReadTitle({files}: {files: readonly File[]}) {
  const only = onlyItem(files);
  return only ? <FileName name={only.name} /> : countLabel(files.length, 'file');
}

function readHint(files: readonly File[]) {
  const only = onlyItem(files);
  return only ? dotted([formatFileSize(only.size), readingWords(files)]) : readingWords(files);
}

function titleOf(bankId: PickedBankId) {
  const bank = pickedBank(bankId);
  if (bank) return `Get your file from ${bankShortName(bank)}`;
  return bankId === OTHER_BANK_ID ? 'Get your file from your bank' : 'Add your file';
}

export function ChooseStep({bankId, onChangeBank, ...step}: ComponentProps<typeof ChooseFile>) {
  const isLocked = useLockedInDemo('POST /bank-imports');
  const [hidesFileTypes, setHidesFileTypes] = useState(true);
  if (!isLocked) return <ChooseFile bankId={bankId} onChangeBank={onChangeBank} {...step} />;
  const bank = pickedBank(bankId);
  const fold = {
    shown: !hidesFileTypes,
    onShownChange: (shown: boolean) => setHidesFileTypes(!shown),
  };
  return (
    <ImportFrame
      setupStep={2}
      title={titleOf(bankId)}
      art={<ImportBankMark size='way' bank={bank} />}
      body={
        <>
          {bankId ? <ExportSteps bank={bank} fold={fold} /> : <FileHints fold={fold} />}
          {bankId && onChangeBank && <ChangeBank onClick={onChangeBank} />}
        </>
      }
      foot={
        <>
          <div className={KEPT_LINE}>{DEMO_IMPORT}</div>
          <DemoSignUpButton />
        </>
      }
    />
  );
}

function ChooseFile({
  step,
  bankId,
  hidesFileTypes,
  onHidesFileTypes,
  onChangeBank,
  onFiles,
  onFolderUnread,
  onMapColumns,
  onTellUs,
}: {
  step: Extract<ImportStep, {kind: 'choose' | 'reading'}>;
  bankId: PickedBankId;
  hidesFileTypes: boolean;
  onHidesFileTypes: (hides: boolean) => void;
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
  const computerLink = useComputerLink(bankId);
  const takeFiles = (chosen: File[]) => {
    computerLink.clearFailure();
    onFiles(chosen);
  };
  const {input, browse, over, dropTarget} = useFileChoice({
    onFiles: (chosen) => !isReading && takeFiles(chosen),
    onFolderUnread,
  });
  const [opened, setOpened] = useState<boolean>();
  const bank = pickedBank(bankId);
  const dropHint = canDrop ? 'Drop here or browse' : undefined;
  const read = step.files === files ? 'again' : 'other';
  const running = isReading ? read : null;
  const waiting =
    running === 'other' ? {title: reads, detail: <FileWords files={step.files} />} : undefined;

  const problem = failure && (
    <ImportProblem
      failure={failure}
      files={files}
      refused={shown.refused ?? files.map(({name}) => name)}
      over={over}
      waiting={waiting}
      actions={
        <ProblemActions
          failure={failure}
          canRetry={files.length > 0}
          bankId={bankId}
          running={running}
          reads={reads}
          onAgain={() => takeFiles(files)}
          onOther={browse}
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
      waiting={waiting}
      actions={
        <>
          <Button {...readAction('again', running, reads)} onClick={() => takeFiles(files)}>
            Import
          </Button>
          <ChooseAnother asText {...readAction('other', running, reads)} onClick={browse} />
        </>
      }
    >
      <FileList files={files} />
    </StepPanel>
  );
  const panel = problem || chosen;
  const isAlone = !bankId && (wide || !panel);
  const fold = {
    shown: opened ?? (!hidesFileTypes && (isAlone || namesTheFiles(failure))),
    onShownChange: (next: boolean) => {
      setOpened(next);
      onHidesFileTypes(!next);
    },
  };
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

  const isOnPhone = !wide && !canDrop;
  const linkLeads = isOnPhone && isOnlyOnWebsite(bank);
  const kept = isReading ? (
    <span className='flex max-w-full justify-center'>
      <FileWords files={step.files} />
    </span>
  ) : (
    KEPT
  );
  const chooseFile = {busy: isReading, busyLabel: reads, onClick: browse};

  const chosenFiles = isReading && <ChosenFiles isApart files={step.files} />;

  return (
    <ImportFrame
      setupStep={2}
      title={titleOf(bankId)}
      art={<ImportBankMark size='way' bank={bank} />}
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
            <>
              <SupportedFiles fold={fold} />
              {problem && bankId && isOnPhone && <QuietComputerLink link={computerLink} />}
            </>
          ) : (
            <>
              {bankId ? (
                <ExportSteps
                  bank={bank}
                  fold={fold}
                  computerLink={
                    isOnPhone && !linkLeads && <QuietComputerLink link={computerLink} />
                  }
                />
              ) : (
                <FileHints fold={fold} />
              )}
              {bankId && onChangeBank && <ChangeBank locked={isReading} onClick={onChangeBank} />}
            </>
          )}
          {!wide && chosenFiles}
        </>
      }
      foot={
        !panel &&
        !area &&
        (linkLeads && bankId ? (
          <ComputerLinkFirst
            link={computerLink}
            locked={isReading}
            line={kept}
            chooseFile={chooseFile}
          />
        ) : (
          <>
            <div className={KEPT_LINE}>{kept}</div>
            <Button {...chooseFile}>Choose file</Button>
          </>
        ))
      }
    />
  );
}

const ChangeBank = (action: Pick<ComponentProps<typeof Button>, 'locked' | 'onClick'>) => (
  <div className='flex border-t border-rule'>
    <Button variant='text' {...action}>
      Change bank
    </Button>
  </div>
);

type Read = 'again' | 'other';
type ReadAction = Pick<ComponentProps<typeof Button>, 'busy' | 'busyLabel' | 'locked' | 'onClick'>;

const readAction = (read: Read, running: Read | null, busyLabel: string) => ({
  busy: running === read,
  busyLabel,
  locked: running !== null && running !== read,
});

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
  running,
  reads,
  onAgain,
  onOther,
  onMapColumns,
  onTellUs,
}: {
  failure: ShownFailure;
  canRetry: boolean;
  bankId: PickedBankId;
  running: Read | null;
  reads: string;
  onAgain: () => void;
  onOther: () => void;
  onMapColumns: (failure: Refused) => void;
  onTellUs: () => void;
}) {
  const refused = failure.kind === 'refused' ? failure : null;
  const mappable = canRetry && refused?.mapFile ? refused : null;
  const locked = running !== null;
  return (
    <>
      {mappable && (
        <Button locked={locked} onClick={() => onMapColumns(mappable)}>
          Work out the columns
        </Button>
      )}
      {canRetry && !mappable && (
        <Button {...readAction('again', running, reads)} onClick={onAgain}>
          Try again
        </Button>
      )}
      <ChooseAnother asText={canRetry} {...readAction('other', running, reads)} onClick={onOther} />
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
  (failure.code === 'layout_unknown' && failure.mapFile === null) ||
  (READ_BY_OTHER_FORMATS.includes(failure.code) && pickedBank(bankId)?.status !== 'verified');
