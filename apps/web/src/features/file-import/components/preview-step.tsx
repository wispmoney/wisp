import {
  BANK_IMPORT_CURRENCIES,
  type BankImportLayoutProposal,
  type ConfirmBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {useEffect, useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {DataTable} from '@/components/core/data-table';
import {FactsList} from '@/components/core/facts-list';
import {Fold} from '@/components/core/fold';
import {FormMessage} from '@/components/core/form-message';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {SelectField} from '@/components/core/select-field';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useFailureReport} from '@/hooks/use-failure-report';
import {HttpError, errorCode} from '@/utils/api';
import {currencyOptions} from '@/utils/currency-options';

import {useBankImportBanks} from '../api/use-bank-import-banks';
import {readingWords} from '../utils/import-format';
import {
  DATE_CHECK_COPY,
  END_CHECK_COPY,
  OTHER_BANK,
  dateExampleInWords,
  guessedBankChoice,
  mappingFacts,
  previewWords,
} from '../utils/layout-mapping';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {ChosenFiles, FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {LayoutBankField} from './layout-bank-field';
import {PreviewList, PreviewTotals} from './preview-rows';
import {COLUMNS_TITLE, type ImportStep} from './use-file-import';

const NO_BANKS: readonly string[] = [];
const SAVE_FAILED = "Couldn't save this layout";

type ColumnsStep = Extract<ImportStep, {kind: 'preview'}>;

export function PreviewStep({
  step,
  bankId,
  isReading,
  onTyped,
  onConfirm,
  onReject,
}: {
  step: ColumnsStep;
  bankId: PickedBankId;
  isReading: boolean;
  onTyped: (typed: ColumnsStep['typed']) => void;
  onConfirm: (request: ConfirmBankImportLayoutProposalRequest) => Promise<void>;
  onReject: () => void;
}) {
  const formId = useId();
  const listId = useId();
  const {proposal, typed, files} = step;
  const {preview, mapping, currencyNeeded, defaultCurrency} = proposal;
  const [isSaving, setIsSaving] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const {inPlace, giveWay, trackShown, attempt} = useFailureReport(`${SAVE_FAILED}. Try again.`, {
    toastId: 'bank-import-layout-confirm-failed',
    toast: {title: SAVE_FAILED, description: 'Try again in a moment.'},
  });
  useEffect(() => trackShown(true), [trackShown]);
  const busy = isSaving || isReading;
  const bankList = useBankImportBanks(proposal.id, {enabled: !busy});
  const banks = bankList.data ?? NO_BANKS;
  const bankChoice = typed?.bank ?? guessedBankChoice(proposal.bankName, banks);
  const otherBankName = typed?.otherBankName ?? proposal.bankName ?? '';
  const chosenName = bankChoice === OTHER_BANK ? otherBankName : bankChoice;
  const bankName = bankList.data ? chosenName.trim() : '';
  const currency = typed?.currency ?? defaultCurrency;
  const change = (part: ColumnsStep['typed']) => {
    setRefusal(undefined);
    giveWay();
    onTyped({...typed, ...part});
  };

  const confirm = async () => {
    if (busy || !bankName) return;
    const report = attempt();
    setRefusal(undefined);
    setIsSaving(true);
    try {
      await onConfirm({bankName, ...(currencyNeeded ? {currency} : {})});
    } catch (error) {
      if (error instanceof HttpError && errorCode(error, ['bank_name_reserved']))
        setRefusal(error.message);
      else report(error);
    }
    setIsSaving(false);
  };

  return (
    <ImportFrame
      title={COLUMNS_TITLE}
      art={<ImportBankMark large bank={pickedBank(bankId)} />}
      description={<FileWords files={[files[step.file - 1]]}>{previewWords(preview)}</FileWords>}
      side={
        <>
          <DatesRead proposal={proposal} />
          <PreviewTotals preview={preview} currency={currencyNeeded ? currency : null} />
        </>
      }
      body={
        <>
          <p id={listId} className='pb-2 font-text text-copy text-pretty text-ink-soft'>
            These are the first and last transactions of your file, as they would be imported.
          </p>
          <PreviewList
            preview={preview}
            currency={currencyNeeded ? currency : null}
            labelledBy={listId}
          />
          <div className='mt-3 border-b border-rule'>
            <Fold title='How this file is read'>
              <FactsList facts={mappingFacts(mapping)} />
            </Fold>
          </div>
          <form
            id={formId}
            noValidate
            className='grid grid-cols-1 gap-4 pt-4.5'
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {currencyNeeded && (
              <CurrencyField
                value={currency}
                suggested={defaultCurrency}
                busy={busy}
                onChange={(next) => change({currency: next})}
              />
            )}
            <LayoutBankField
              list={bankList}
              banks={banks}
              choice={bankChoice}
              onChoice={(bank) => change({bank})}
              otherName={otherBankName}
              onOtherName={(name) => change({otherBankName: name})}
              refusal={refusal}
              busy={busy}
            />
          </form>
          {files.length > 1 && (
            <div className='pt-4.5'>
              <ChosenFiles files={files} />
            </div>
          )}
        </>
      }
      foot={
        <div className='flex w-full flex-col items-center'>
          <div className='w-full'>
            <FormMessage message={inPlace.text ? {kind: 'failure', text: inPlace.text} : null} />
            <Button
              type='submit'
              form={formId}
              disabled={!bankName}
              busy={busy}
              busyLabel={isReading ? readingWords(files) : 'Saving…'}
            >
              Looks right
            </Button>
          </div>
          <Button variant='text' locked={busy} onClick={onReject}>
            Not right
          </Button>
        </div>
      }
    />
  );
}

function DatesRead({
  proposal: {dateExample, dateCheck, endCheck},
}: {
  proposal: BankImportLayoutProposal;
}) {
  const {written, read} = dateExampleInWords(dateExample);
  return (
    <div className='pb-3'>
      {written === null ? (
        <PropertyGroup>
          <PropertyRow label='First date' value={read} />
        </PropertyGroup>
      ) : (
        <DataTable
          label='Dates'
          head={['Date in the file', 'Read as']}
          rows={[{key: written, cells: [written, read]}]}
        />
      )}
      {dateCheck && (
        <div role='note' aria-label='Date check'>
          <FormMessage message={{kind: 'warning', text: DATE_CHECK_COPY}} />
        </div>
      )}
      {endCheck && (
        <div role='note' aria-label='End of file check'>
          <FormMessage message={{kind: 'warning', text: END_CHECK_COPY[endCheck]}} />
        </div>
      )}
    </div>
  );
}

function CurrencyField({
  value,
  suggested,
  busy,
  onChange,
}: {
  value: string;
  suggested: string;
  busy: boolean;
  onChange: (currency: string) => void;
}) {
  const connectedCurrencies = useActiveBankAccounts().accounts.map(({currency}) => currency);
  return (
    <SelectField
      label='Currency'
      hint="The file doesn't say."
      value={value}
      busy={busy}
      onValueChange={onChange}
      options={currencyOptions({
        options: [...new Set([...BANK_IMPORT_CURRENCIES, suggested])],
        connectedCurrencies,
      })}
      search={{
        label: 'Search by code or name',
        noMatch: 'No matching currency. Clear the search to see them all.',
      }}
    />
  );
}
