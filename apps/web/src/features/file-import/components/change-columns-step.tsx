import {
  BANK_IMPORT_DATE_FORMATS,
  type BankImportDateFormat,
  type BankImportFileColumn,
  type BankImportLayoutMapping,
  type CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {useEffect, useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {TextField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {PropertyControl} from '@/components/core/property-row';
import {Select, type ShortOption} from '@/components/core/select';
import {StepAction} from '@/components/core/step-form';
import {StepHint} from '@/components/core/step-page';
import {useFailureReport} from '@/hooks/use-failure-report';
import {NetworkError} from '@/utils/api';

import {
  type ColumnsDraft,
  type Uses,
  amountKind,
  choicesFor,
  chooseUse,
  chosenFor,
  columnOf,
  correctionOf,
  draftOf,
  draftProblem,
  holdsDate,
  misfitWords,
} from '../utils/columns-draft';
import {readingWords} from '../utils/import-format';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {layoutRefusal} from '../utils/refusal-copy';
import {type DateCell, countsDays, readDate} from '../utils/written-dates';
import {DateReadings} from './date-readings';
import {FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {
  CHANGE_COLUMNS_TITLE,
  type ChangeColumnsStep as ChangeColumnsStepState,
} from './use-file-import';

const READ_FAILED = "Couldn't read your file again";
const LOST = 'The connection was lost while reading your file. Try again.';
const MINUS_MEANS = [
  {value: 'moneyOut', label: 'Money out'},
  {value: 'moneyIn', label: 'Money in'},
];
const BALANCE_SIDES = [
  {value: 'after', label: 'After each transaction'},
  {value: 'before', label: 'Before each transaction'},
];

function dateCell({proposal}: ChangeColumnsStepState, draft: ColumnsDraft): DateCell | null {
  const {mapping, fileColumns, dateExample} = proposal;
  const column = columnOf(draft, 'date');
  if (column === null) return null;
  const isProposed = mapping.columns.some((one) => one.field === 'date' && one.column === column);
  if (isProposed) return dateExample;
  const {example, ...cell} = fileColumns[column - 1];
  return example === null ? null : {...cell, written: example};
}

export function ChangeColumnsStep({
  step,
  bankId,
  onDraft,
  onShow,
}: {
  step: ChangeColumnsStepState;
  bankId: PickedBankId;
  onDraft: (draft: ColumnsDraft) => void;
  onShow: (mapping: CorrectBankImportLayoutProposalRequest) => Promise<void>;
}) {
  const formId = useId();
  const {proposal, files} = step;
  const file = files[step.file - 1];
  const draft = step.draft ?? draftOf(proposal.mapping);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const {inPlace, giveWay, trackShown, attempt} = useFailureReport(`${READ_FAILED}. Try again.`, {
    toastId: 'bank-import-columns-failed',
    toast: {title: READ_FAILED, description: 'Try again in a moment.'},
  });
  useEffect(() => trackShown(true), [trackShown]);
  const cell = dateCell(step, draft);
  const reading = cell && readDate(cell, draft.dateFormat);
  const dateOrders = BANK_IMPORT_DATE_FORMATS.map((value) => ({
    value,
    label: value,
    detail: (cell && !countsDays(cell) && readDate(cell, value).read) || '',
  }));
  const problem = draftProblem(draft);
  const said = problem ?? refusal ?? inPlace.text;
  const misfit = reading?.fits === false ? misfitWords(reading) : null;
  const kind = amountKind(draft);
  const change = (next: ColumnsDraft) => {
    setRefusal(undefined);
    giveWay();
    onDraft(next);
  };

  const show = async () => {
    if (busy || problem) return;
    const report = attempt();
    setRefusal(undefined);
    setBusy(true);
    try {
      await onShow(correctionOf(draft, step.accountLine));
    } catch (error) {
      const isLost = error instanceof NetworkError && error.sent;
      const words = isLost ? LOST : layoutRefusal(error);
      if (words) setRefusal(words);
      else report(error);
    }
    setBusy(false);
  };

  return (
    <ImportFrame
      title={CHANGE_COLUMNS_TITLE}
      art={<ImportBankMark large bank={pickedBank(bankId)} />}
      description={<FileWords files={[file]} />}
      side={<DateReadings reading={reading} counts={countsDays(cell ?? proposal.dateExample)} />}
      body={
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void show();
          }}
        >
          <StepHint>
            Compare the examples with your bank&apos;s statement. Change what is wrong.
          </StepHint>
          <ul className='@container/rows divide-y divide-rule'>
            {proposal.fileColumns.map((column) => (
              <ColumnRow
                key={column.column}
                column={column}
                draft={draft}
                proposed={proposal.mapping}
                busy={busy}
                onChange={change}
              />
            ))}
            <ChoiceRow
              label='Date order'
              value={draft.dateFormat}
              options={dateOrders}
              busy={busy}
              onChoose={(dateFormat) =>
                change({...draft, dateFormat: dateFormat as BankImportDateFormat})
              }
            />
            {(kind === 'signed' || kind === 'positiveOut') && (
              <ChoiceRow
                label='Minus means'
                value={draft.minusMeans}
                options={MINUS_MEANS}
                busy={busy}
                onChoose={(minusMeans) =>
                  change({...draft, minusMeans: minusMeans as ColumnsDraft['minusMeans']})
                }
              />
            )}
            {columnOf(draft, 'balance') !== null && (
              <ChoiceRow
                label='The balance is'
                value={draft.balance}
                options={BALANCE_SIDES}
                busy={busy}
                onChoose={(balance) =>
                  change({...draft, balance: balance as ColumnsDraft['balance']})
                }
              />
            )}
          </ul>
          {kind === 'direction' && (
            <div className='grid grid-cols-1 gap-4 border-t border-rule pt-3.5'>
              {(['moneyOut', 'moneyIn'] as const).map((direction) => (
                <TextField
                  key={direction}
                  label={
                    direction === 'moneyOut'
                      ? 'Word in the file for money out'
                      : 'Word in the file for money in'
                  }
                  autoComplete='off'
                  value={draft.words[direction]}
                  busy={busy}
                  onChange={(event) =>
                    change({...draft, words: {...draft.words, [direction]: event.target.value}})
                  }
                />
              ))}
            </div>
          )}
        </form>
      }
      foot={
        <StepAction message={messageOf(said, misfit)}>
          <Button
            type='submit'
            form={formId}
            disabled={problem !== null}
            busy={busy}
            busyLabel={readingWords([file])}
          >
            Show transactions
          </Button>
        </StepAction>
      }
    />
  );
}

const encoded = (uses: Uses) => uses.join('+');

function messageOf(failure: string | undefined, warning: string | null): FormMessageContent | null {
  if (failure) return {kind: 'failure', text: failure};
  return warning ? {kind: 'warning', text: warning} : null;
}

function ColumnRow({
  column: {column, header, example, ...cell},
  draft,
  proposed,
  busy,
  onChange,
}: {
  column: BankImportFileColumn;
  draft: ColumnsDraft;
  proposed: BankImportLayoutMapping;
  busy: boolean;
  onChange: (draft: ColumnsDraft) => void;
}) {
  const isDate = cell.isDayCount || holdsDate(draft, column);
  const {written, read} =
    example !== null && isDate
      ? readDate({...cell, written: example}, draft.dateFormat)
      : {written: example, read: null};
  const choices = choicesFor(proposed, draft, column).map((choice) => ({
    ...choice,
    value: encoded(choice.uses),
  }));
  return (
    <ChoiceRow
      label={header ?? `Column ${column}`}
      detail={written ?? read}
      value={encoded(chosenFor(draft, column))}
      options={choices}
      busy={busy}
      onChoose={(value) => {
        const chosen = choices.find((choice) => choice.value === value);
        if (chosen) onChange(chooseUse(draft, column, chosen.uses));
      }}
    />
  );
}

function ChoiceRow({
  label,
  detail = null,
  value,
  options,
  busy,
  onChoose,
}: {
  label: string;
  detail?: string | null;
  value: string | null;
  options: readonly ShortOption[];
  busy: boolean;
  onChoose: (value: string) => void;
}) {
  const id = useId();
  return (
    <li>
      <PropertyControl
        label={label}
        detail={detail}
        controlId={id}
        control={
          <Select
            id={id}
            label={label}
            value={value}
            options={options}
            locked={busy}
            onValueChange={onChoose}
          />
        }
      />
    </li>
  );
}
