import type {BankImportSummary} from '@wisp/contracts';

import {dropFromFirstHome} from '@/utils/first-home';
import {doneWords} from '@/utils/place-name';

import type {ImportStep} from '../utils/import-step';
import {addressKey} from '../utils/step-address';
import {DuplicatesStep} from './duplicates-step';
import {ImportedRowsStep} from './imported-rows-step';
import {NeverSentStep} from './never-sent-step';
import {RemoveStep, SummaryStep} from './summary-steps';
import type {FileImportController} from './use-file-import';

export function ImportedSteps({
  step,
  summary,
  controller,
  originName,
}: {
  step: Extract<ImportStep, {summary: BankImportSummary}>;
  summary: BankImportSummary;
  controller: FileImportController;
  originName: string;
}) {
  const {setStep, close, importAnother} = controller;
  if (step.kind === 'summary')
    return (
      <SummaryStep
        key={summary.id}
        summary={summary}
        leftList={controller.leftList}
        originName={originName}
        onStep={setStep}
        onImport={() => importAnother(summary)}
        onClose={() => close()}
      />
    );
  if (step.kind === 'listed')
    return (
      <ImportedRowsStep
        key={summary.id}
        summary={summary}
        view={controller.rowsViewOf(addressKey({step: 'rows', import: summary.id}))}
        onView={(changes) =>
          controller.keepRowsView(addressKey({step: 'rows', import: summary.id}), changes)
        }
        doneWords={doneWords(originName)}
        onClose={() => close()}
      />
    );
  if (step.kind === 'neverSent')
    return (
      <NeverSentStep
        key={step.list}
        summary={summary}
        kind={step.list}
        onDone={() => setStep({kind: 'summary', summary})}
      />
    );
  if (step.kind === 'review')
    return (
      <DuplicatesStep
        summary={summary}
        at={step.at}
        answers={step.answers}
        onMove={(at, answers) => setStep({...step, at, answers})}
        onDone={(next, said) => setStep({kind: 'summary', summary: next, said})}
      />
    );
  return (
    <RemoveStep
      summary={summary}
      onCancel={() => setStep({kind: 'summary', summary})}
      onRemoved={() => {
        dropFromFirstHome(summary.id);
        close();
      }}
    />
  );
}
