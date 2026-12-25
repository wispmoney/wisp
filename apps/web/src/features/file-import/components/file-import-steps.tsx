import {useQuery} from '@tanstack/react-query';
import {useEffect, useRef} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {CountryStep} from '@/features/banking/components/picker-parts';

import {bankImportsQueryOptions} from '../api/use-bank-imports';
import {possibleDuplicates} from '../utils/import-format';
import {PICKER_COUNTRY_OPTIONS} from '../utils/picked-bank';
import {accountQuestionKey} from '../utils/refusal-copy';
import {BankPicker} from './bank-picker';
import {ChooseStep} from './choose-step';
import {DoubtfulRowsReview} from './doubtful-rows-review';
import {FileList} from './file-choice';
import {FoundStep} from './found-step';
import {ImportFrame} from './import-frame';
import {PreviewStep} from './preview-step';
import {QuestionStep} from './question-step';
import {RemoveStep, SummaryStep} from './summary-steps';
import {BankRequestSentStep, TellUsYourBankStep} from './tell-us-your-bank';
import {type FileImportController} from './use-file-import';

export function FileImportSteps({
  controller,
  onBack,
  firstRun = false,
}: {
  controller: FileImportController;
  onBack?: () => void;
  firstRun?: boolean;
}) {
  const {step, setStep, setOpen, run, propose, bankId, pickBank, pickerCountry, setPickerCountry} =
    controller;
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
    else if (shownId !== null && wasListed.current === shownId) setOpen(false);
  }, [listed, shownId, setOpen]);

  const noFiles = step.kind === 'choose' && step.files.length === 0;
  const fresh = noFiles && step.failure === null;
  const toPicker = () => setStep({kind: 'bank'});
  const backFromChoose = () => {
    if (bankId) {
      if (noFiles) return toPicker;
      return undefined;
    }
    if (fresh) return onBack;
    return undefined;
  };

  if (step.kind === 'bank')
    return (
      <ImportFrame
        title='Which bank is the file from?'
        onBack={onBack}
        backLabel='Back to Add data'
        scroll={false}
        body={
          <BankPicker
            country={pickerCountry}
            onChangeCountry={() => setStep({kind: 'bankCountry'})}
            onPick={pickBank}
          />
        }
      />
    );
  if (step.kind === 'bankCountry')
    return (
      <ImportFrame
        title='Choose a country'
        onBack={toPicker}
        scroll={false}
        body={
          <div className='flex min-h-0 flex-col max-md:h-[min(68dvh,--spacing(128))] md:flex-1'>
            <CountryStep
              countries={PICKER_COUNTRY_OPTIONS}
              selected={pickerCountry}
              onSelect={(code) => {
                setPickerCountry(code);
                toPicker();
              }}
            />
          </div>
        }
      />
    );
  if (step.kind === 'choose')
    return (
      <ChooseStep
        step={step}
        bankId={bankId}
        onBack={backFromChoose()}
        onChangeBank={noFiles ? toPicker : undefined}
        onFiles={(files) => void run(files)}
        onMapColumns={(failure) => void propose(step.files, failure)}
        onTellUs={() => setStep({kind: 'tell', back: step})}
      />
    );
  if (step.kind === 'tell')
    return (
      <TellUsYourBankStep
        bankId={bankId}
        onBack={() => setStep(step.back)}
        onSent={() => setStep({kind: 'told'})}
      />
    );
  if (step.kind === 'told') return <BankRequestSentStep onDone={() => setOpen(false)} />;
  if (step.kind === 'reading')
    return (
      <ImportFrame
        title='Import a file'
        body={
          <div className='grid grid-cols-1 gap-4'>
            <p role='status' className='flex items-center text-body-small text-muted-foreground'>
              <PendingLabel>Finding accounts and dates…</PendingLabel>
            </p>
            <FileList files={step.files} />
          </div>
        }
      />
    );
  if (step.kind === 'found')
    return (
      <FoundStep
        key={step.preview.accounts.map(({id, name}) => id ?? name).join('|')}
        step={step}
        onBack={() => setStep({kind: 'choose', files: step.files, failure: null})}
        onImport={(names) => void controller.importFound(step, names)}
      />
    );
  if (step.kind === 'importing' && firstRun)
    return (
      <ImportFrame
        title='Building your Home'
        body={
          <p role='status' className='flex items-center text-body-small text-muted-foreground'>
            <PendingLabel>Saving your transactions and filling in Home…</PendingLabel>
          </p>
        }
      />
    );
  if (step.kind === 'importing')
    return (
      <ImportFrame
        title='Import a file'
        body={<FileList files={step.files} />}
        footer={
          <Button disabled>
            <PendingLabel>Importing…</PendingLabel>
          </Button>
        }
      />
    );
  if (step.kind === 'proposing')
    return (
      <ImportFrame
        title='Import a file'
        body={
          <div className='grid grid-cols-1 gap-4'>
            <p role='status' className='flex items-center text-body-small text-muted-foreground'>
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
  if (step.kind === 'preview')
    return (
      <PreviewStep
        key={step.proposal.id}
        step={step}
        onConfirm={(request) => controller.confirmProposal(step, request)}
        onReject={() => controller.rejectProposal(step)}
      />
    );
  if (step.kind === 'question')
    return (
      <QuestionStep
        key={step.questions.map(accountQuestionKey).join('|')}
        step={step}
        onCancel={() => setStep({kind: 'choose', files: [], failure: null})}
        onImport={(choices) => void run(step.files, choices)}
      />
    );
  if (step.kind === 'summary')
    return <SummaryStep summary={shown!} onStep={setStep} onClose={() => setOpen(false)} />;
  if (step.kind === 'review')
    return (
      <ImportFrame
        title={`Review ${possibleDuplicates(step.count)}`}
        onBack={() => setStep({kind: 'summary', summary: shown!})}
        body={
          <DoubtfulRowsReview
            summary={shown!}
            onSummary={(summary) => setStep({...step, summary})}
            onDone={(summary) => setStep({kind: 'summary', summary})}
          />
        }
      />
    );
  return (
    <RemoveStep
      summary={shown!}
      onCancel={() => setStep({kind: 'summary', summary: shown!})}
      onRemoved={() => setOpen(false)}
    />
  );
}
