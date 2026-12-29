import {useQuery} from '@tanstack/react-query';
import {useEffect, useRef} from 'react';

import {StepHint} from '@/components/core/step-page';
import {realText} from '@/utils/account-numbers';
import {dropFromFirstHome} from '@/utils/first-home';

import {bankImportsQueryOptions} from '../api/use-bank-imports';
import {doneWords} from '../utils/import-format';
import {pickedBank} from '../utils/picked-bank';
import {accountQuestionKey} from '../utils/refusal-copy';
import {addressKey} from '../utils/step-address';
import {ChangeColumnsStep} from './change-columns-step';
import {ChooseStep} from './choose-step';
import {DuplicatesStep} from './duplicates-step';
import {FileRowsStep} from './file-rows-step';
import {ChosenFiles, FileWords} from './file-words';
import {FindBankStep} from './find-bank-step';
import {FoundStep} from './found-step';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {ImportedRowsStep} from './imported-rows-step';
import {NeverSentStep} from './never-sent-step';
import {OpeningImport} from './opening-import';
import {PreviewStep} from './preview-step';
import {QuestionStep} from './question-step';
import {RemoveStep, SummaryStep} from './summary-steps';
import {BankRequestSentStep, TellUsYourBankStep} from './tell-us-your-bank';
import {type FileImportController, buildingHome} from './use-file-import';
import {WorkingOutStep} from './working-out-step';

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
        bankId={bankId}
        isReading={step.kind === 'reading'}
        onTyped={(typed) => controller.keepTyped({...answered, typed})}
        onChangeColumns={() => controller.changeColumns(answered)}
        onConfirm={(request) => controller.confirmProposal(answered, request)}
        onDateOrder={(dateFormat) => controller.readDatesAs(answered, dateFormat)}
      />
    );
  if (step.kind === 'change')
    return (
      <ChangeColumnsStep
        key={step.proposal.id}
        step={step}
        bankId={bankId}
        onDraft={(draft) => controller.keepTyped({...step, draft})}
        onShow={(mapping) => controller.correctColumns(step, mapping)}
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
        setupStep={3}
        title='Building your Home'
        art={<ImportBankMark size='way' bank={pickedBank(building.found.bankId)} />}
        description={<FileWords files={building.files} />}
        body={
          <>
            <StepHint working>Saving your transactions and filling in Home…</StepHint>
            <ChosenFiles files={building.files} />
          </>
        }
      />
    );
  const found = step.kind === 'importing' ? step.found : step;
  if (found.kind === 'found' && controller.isListing)
    return (
      <FileRowsStep
        step={found}
        isImporting={step.kind === 'importing'}
        view={controller.rowsViewOf(found.importId)}
        onView={(changes) => controller.keepRowsView(found.importId, changes)}
        onImport={(names) => void controller.importFound(found, names)}
      />
    );
  if (found.kind === 'found')
    return (
      <FoundStep
        key={found.preview.accounts
          .map((account) => account.id ?? realText(account.name))
          .join('|')}
        step={found}
        isImporting={step.kind === 'importing'}
        leftList={controller.leftList}
        onRows={controller.openRows}
        onNames={(names) => controller.keepTyped({...found, names})}
        onImport={(names) => void controller.importFound(found, names)}
      />
    );
  if (step.kind === 'proposing')
    return (
      <WorkingOutStep
        file={step.files[step.file - 1]}
        bankId={bankId}
        onCancel={controller.cancelProposal}
      />
    );
  if (step.kind === 'summary')
    return (
      <SummaryStep
        key={shown!.id}
        summary={shown!}
        leftList={controller.leftList}
        originName={originName}
        onStep={setStep}
        onImport={() => importAnother(shown!)}
        onClose={() => close()}
      />
    );
  if (step.kind === 'listed')
    return (
      <ImportedRowsStep
        key={shown!.id}
        summary={shown!}
        view={controller.rowsViewOf(addressKey({step: 'rows', import: shown!.id}))}
        onView={(changes) =>
          controller.keepRowsView(addressKey({step: 'rows', import: shown!.id}), changes)
        }
        doneWords={doneWords(originName)}
        onClose={() => close()}
      />
    );
  if (step.kind === 'neverSent')
    return (
      <NeverSentStep
        key={step.list}
        summary={shown!}
        kind={step.list}
        onDone={() => setStep({kind: 'summary', summary: shown!})}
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
      onRemoved={() => {
        dropFromFirstHome(shown!.id);
        close();
      }}
    />
  );
}
