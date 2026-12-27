import {useQuery} from '@tanstack/react-query';
import {LoaderCircle} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';

import {bankImportsQueryOptions} from '../api/use-bank-imports';
import {pickedBank} from '../utils/picked-bank';
import {accountQuestionKey} from '../utils/refusal-copy';
import {ChooseStep} from './choose-step';
import {DuplicatesStep} from './duplicates-step';
import {FileList} from './file-choice';
import {ChosenFiles, FileWords} from './file-words';
import {FindBankStep} from './find-bank-step';
import {FoundStep} from './found-step';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {OpeningImport} from './opening-import';
import {PreviewStep} from './preview-step';
import {QuestionStep} from './question-step';
import {RemoveStep, SummaryStep} from './summary-steps';
import {BankRequestSentStep, TellUsYourBankStep} from './tell-us-your-bank';
import {type FileImportController, buildingHome} from './use-file-import';

export function FileImportSteps({
  controller,
  followsBanks,
  originName,
}: {
  controller: FileImportController;
  followsBanks: boolean;
  originName: string;
}) {
  const {
    step,
    setStep,
    close,
    firstRun,
    openImported,
    run,
    propose,
    bankId,
    pickBank,
    pickerCountry,
    setPickerCountry,
    importAnother,
  } = controller;
  const {data: imports} = useQuery({
    ...bankImportsQueryOptions,
    enabled: false,
    select: (list) => list.imports,
  });
  const shownId = 'summary' in step ? step.summary.id : null;
  const listedSummary = imports?.find((summary) => summary.id === shownId);
  const shown = 'summary' in step ? (listedSummary ?? step.summary) : null;
  const listed = listedSummary !== undefined;
  const wasListed = useRef<string | null>(null);
  useEffect(() => {
    if (listed) wasListed.current = shownId;
    else if (shownId !== null && wasListed.current === shownId) close();
  }, [listed, shownId, close]);

  if (step.kind === 'opening')
    return (
      <OpeningImport
        isSummary={step.to === 'summary'}
        error={step.error}
        onRetry={() => void openImported(step.to, step.importId, step.question)}
      />
    );
  if (step.kind === 'bank')
    return (
      <FindBankStep
        country={pickerCountry}
        onCountry={setPickerCountry}
        search={controller.bankSearch}
        onSearch={controller.setBankSearch}
        onPick={pickBank}
      />
    );
  const answered = step.kind === 'reading' ? step.answered : step;
  if (answered?.kind === 'question')
    return (
      <QuestionStep
        key={answered.questions.map(accountQuestionKey).join('|')}
        step={answered}
        bankId={bankId}
        isReading={step.kind === 'reading'}
        onAnswers={(answers) => controller.keepTyped({...answered, answers})}
        onImport={(choices) => void run(answered.files, {answered, accountChoices: choices})}
      />
    );
  if (answered?.kind === 'preview')
    return (
      <PreviewStep
        key={answered.proposal.id}
        step={answered}
        isReading={step.kind === 'reading'}
        onTyped={(typed) => controller.keepTyped({...answered, typed})}
        onConfirm={(request) => controller.confirmProposal(answered, request)}
        onReject={() => controller.rejectProposal(answered)}
      />
    );
  if (step.kind === 'choose' || step.kind === 'reading')
    return (
      <ChooseStep
        step={step}
        bankId={bankId}
        onChangeBank={followsBanks ? undefined : () => setStep({kind: 'bank'})}
        onFiles={(files) => void run(files, step.kind === 'choose' ? {from: step} : {})}
        onFolderUnread={controller.refuseFolder}
        onMapColumns={(failure) => void propose(step.files, failure)}
        onTellUs={() => step.kind === 'choose' && setStep({kind: 'tell', back: step})}
      />
    );
  if (step.kind === 'tell')
    return <TellUsYourBankStep bankId={bankId} onSent={() => setStep({kind: 'told'})} />;
  if (step.kind === 'told') return <BankRequestSentStep onDone={() => close()} />;
  const building = buildingHome(step, firstRun);
  if (building)
    return (
      <ImportFrame
        title='Building your Home'
        art={<ImportBankMark large bank={pickedBank(building.found.bankId)} />}
        description={<FileWords files={building.files} />}
        body={
          <>
            <p
              role='status'
              className='mb-3.5 flex items-start gap-2.5 font-text text-copy text-pretty text-ink-soft'
            >
              <LoaderCircle
                aria-hidden
                className='mt-0.5 size-4 shrink-0 icon-stroke text-action motion-safe:animate-spin'
              />
              Saving your transactions and filling in Home…
            </p>
            <ChosenFiles files={building.files} />
          </>
        }
      />
    );
  const found = step.kind === 'importing' ? step.found : step;
  if (found.kind === 'found')
    return (
      <FoundStep
        key={found.preview.accounts.map(({id, name}) => id ?? name).join('|')}
        step={found}
        isImporting={step.kind === 'importing'}
        onNames={(names) => controller.keepTyped({...found, names})}
        onImport={(names) => void controller.importFound(found, names)}
      />
    );
  if (step.kind === 'proposing')
    return (
      <ImportFrame
        title='Import a file'
        body={
          <div className='grid grid-cols-1 gap-4'>
            <p role='status' className='flex items-center font-text text-copy text-ink-soft'>
              <PendingLabel>Working out the columns…</PendingLabel>
            </p>
            <FileList files={[step.files[step.file - 1]]} />
          </div>
        }
        footer={
          <Button variant='outline' onClick={controller.cancelProposal}>
            Cancel
          </Button>
        }
      />
    );
  if (step.kind === 'summary')
    return (
      <SummaryStep
        key={shown!.id}
        summary={shown!}
        originName={originName}
        onStep={setStep}
        onImport={() => importAnother(shown!)}
        onClose={() => close()}
      />
    );
  if (step.kind === 'review')
    return (
      <DuplicatesStep
        summary={shown!}
        at={step.at}
        answers={step.answers}
        onMove={(at, answers) => setStep({...step, at, answers})}
        onDone={(summary, said) => setStep({kind: 'summary', summary, said})}
      />
    );
  return (
    <RemoveStep
      summary={shown!}
      onCancel={() => setStep({kind: 'summary', summary: shown!})}
      onRemoved={() => close()}
    />
  );
}
