import {
  BANK_IMPORT_DATE_FORMATS,
  type BankImportDateFormat,
  type BankImportFileColumn,
  type BankImportLayoutProposal,
  type CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {useEffect, useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {TextField} from '@/components/core/field';
import {FormMessage} from '@/components/core/form-message';
import {PropertyControl} from '@/components/core/property-row';
import {Select, type ShortOption} from '@/components/core/select';
import {useFailureReport} from '@/hooks/use-failure-report';
import {HttpError} from '@/utils/api';

import {
  COLUMN_USES,
  type ColumnsDraft,
  alsoMarksPending,
  amountKind,
  chooseUse,
  columnOf,
  correctionOf,
  draftOf,
  draftProblem,
  holdsDate,
  shownUse,
} from '../utils/columns-draft';
import {readingWords} from '../utils/import-format';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {correctionRefusal} from '../utils/refusal-copy';
import {dateExampleInWords, readExample} from '../utils/written-dates';
import {DateReadings} from './date-readings';
import {FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {
  CHANGE_COLUMNS_TITLE,
  type ChangeColumnsStep as ChangeColumnsStepState,
} from './use-file-import';

const READ_FAILED = "Couldn't read your file again";
const NO_READING = {written: null, read: null, fits: true};
const MINUS_MEANS = [
  {value: 'moneyOut', label: 'Money out'},
  {value: 'moneyIn', label: 'Money in'},
];
const BALANCE_SIDES = [
  {value: 'after', label: 'After each transaction'},
  {value: 'before', label: 'Before each transaction'},
];

function dateReading({proposal}: ChangeColumnsStepState, draft: ColumnsDraft) {
  const {mapping, fileColumns, dateExample} = proposal;
  const column = columnOf(draft, 'date');
  if (column === null) return NO_READING;
  const isUnchanged = mapping.columns.some((one) => one.field === 'date' && one.column === column);
  if (isUnchanged && draft.dateFormat === mapping.dateFormat)
    return dateExampleInWords(dateExample);
  const example = isUnchanged
    ? dateExample.written
    : fileColumns.find((one) => one.column === column)?.example;
  return example ? readExample(example, draft.dateFormat, dateExample) : NO_READING;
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
  const reading = dateReading(step, draft);
  const dateOrders = BANK_IMPORT_DATE_FORMATS.map((value) => ({
    value,
    label: value,
    detail: reading.written ? (dateReading(step, {...draft, dateFormat: value}).read ?? '') : '',
  }));
  const problem = draftProblem(draft, reading.fits ? null : reading.written);
  const said = problem ?? refusal ?? inPlace.text;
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
      await onShow(correctionOf(draft, proposal.mapping.accountLine));
    } catch (error) {
      const words = error instanceof HttpError && correctionRefusal(error);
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
      side={<DateReadings reading={reading} />}
      body={
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void show();
          }}
        >
          <p className='pb-2 font-text text-copy text-pretty text-ink-soft'>
            Compare the examples with your bank&apos;s statement. Change what is wrong.
          </p>
          <ul className='divide-y divide-rule'>
            {proposal.fileColumns.map((column) => (
              <ColumnRow
                key={column.column}
                column={column}
                draft={draft}
                known={proposal.dateExample}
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
        <div className='w-full'>
          <FormMessage message={said ? {kind: 'failure', text: said} : null} />
          <Button
            type='submit'
            form={formId}
            disabled={problem !== null}
            busy={busy}
            busyLabel={readingWords([file])}
          >
            Show transactions
          </Button>
        </div>
      }
    />
  );
}

function ColumnRow({
  column: {column, header, example},
  draft,
  known,
  busy,
  onChange,
}: {
  column: BankImportFileColumn;
  draft: ColumnsDraft;
  known: BankImportLayoutProposal['dateExample'];
  busy: boolean;
  onChange: (draft: ColumnsDraft) => void;
}) {
  const name = header ?? `Column ${column}`;
  const {written, read} =
    example && holdsDate(draft, column)
      ? readExample(example, draft.dateFormat, known)
      : {written: example, read: null};
  return (
    <ChoiceRow
      label={name}
      detail={[
        written ?? read,
        alsoMarksPending(draft, column) && 'Also marks pending transactions',
      ]
        .filter(Boolean)
        .join(' · ')}
      value={shownUse(draft, column)}
      options={COLUMN_USES}
      busy={busy}
      onChoose={(use) => onChange(chooseUse(draft, column, use))}
    />
  );
}

function ChoiceRow({
  label,
  detail,
  value,
  options,
  busy,
  onChoose,
}: {
  label: string;
  detail?: string;
  value: string | null;
  options: readonly ShortOption[];
  busy: boolean;
  onChoose: (value: string) => void;
}) {
  return (
    <li className='py-2'>
      <PropertyControl
        label={
          <span className='block'>
            <span className='block text-row text-ink'>{label}</span>
            {detail && <span className='mt-0.5 block text-detail text-ink-quiet'>{detail}</span>}
          </span>
        }
        control={
          <Select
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
