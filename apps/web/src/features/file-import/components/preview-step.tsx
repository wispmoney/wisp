import {
  BANK_IMPORT_CURRENCIES,
  type BankImportDateFormat,
  type ConfirmBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {FactsList} from '@/components/core/facts-list';
import {Fold} from '@/components/core/fold';
import {FormMessage} from '@/components/core/form-message';
import {SelectField} from '@/components/core/select-field';
import {StepAction} from '@/components/core/step-form';
import {StepHint} from '@/components/core/step-page';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {HttpError, errorCode} from '@/utils/api';
import {currencyOptions} from '@/utils/currency-options';
import {CURRENCY_SEARCH} from '@/utils/currency-search';

import {readingWords} from '../utils/import-format';
import {
  END_CHECK_COPY,
  OTHER_BANK,
  PREVIEW_COPY,
  guessedBankChoice,
  mappingFacts,
  previewWords,
  shownProposal,
} from '../utils/layout-mapping';
import {type PickedBankId, pickedBank} from '../utils/picked-bank';
import {layoutRefusal} from '../utils/refusal-copy';
import {countsDays, readDate} from '../utils/written-dates';
import {AmountsVisible} from './amounts-visible';
import {DateQuestion} from './date-question';
import {DateReadings} from './date-readings';
import {ChosenFiles, FileWords} from './file-words';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {LayoutBankField} from './layout-bank-field';
import {PreviewList, PreviewTotals} from './preview-rows';
import {COLUMNS_TITLE, type ImportStep} from './use-file-import';

const SAVE_FAILED = "Couldn't save these columns";
const READ_FAILED = "Couldn't read your file again";

type ColumnsStep = Extract<ImportStep, {kind: 'preview'}>;

export function PreviewStep({
  step,
  bankId,
  isReading,
  onTyped,
  onChangeColumns,
  onConfirm,
  onDateOrder,
}: {
  step: ColumnsStep;
  bankId: PickedBankId;
  isReading: boolean;
  onTyped: (typed: ColumnsStep['typed']) => void;
  onChangeColumns: () => void;
  onConfirm: (request: ConfirmBankImportLayoutProposalRequest) => Promise<void>;
  onDateOrder: (dateFormat: BankImportDateFormat) => Promise<void>;
}) {
  const formId = useId();
  const listId = useId();
  const {typed, files} = step;
  const proposal = shownProposal(step.proposal);
  const {preview, mapping, banks, currencyNeeded, defaultCurrency} = proposal;
  const [isSaving, setIsSaving] = useState(false);
  const [bankRefusal, setBankRefusal] = useState<string>();
  const [refusal, setRefusal] = useState<string>();
  const {inPlace, giveWay, attempt} = useFailureInPlace(`${SAVE_FAILED}. Try again.`, {
    toastId: 'bank-import-layout-confirm-failed',
    toast: {title: SAVE_FAILED, description: 'Try again in a moment.'},
  });
  const [isRereading, setIsRereading] = useState(false);
  const reread = useFailureInPlace(`${READ_FAILED}. Try again.`, {
    toastId: 'bank-import-columns-failed',
    toast: {title: READ_FAILED, description: 'Try again in a moment.'},
  });
  const busy = isSaving || isReading || isRereading;
  const said = refusal ?? inPlace.text;
  const bankChoice = typed?.bank ?? guessedBankChoice(proposal.bankName, banks);
  const otherBankName = typed?.otherBankName ?? proposal.bankName ?? '';
  const chosenName = bankChoice === OTHER_BANK ? otherBankName : bankChoice;
  const bankName = chosenName.trim();
  const currency = typed?.currency ?? defaultCurrency;
  const clear = () => {
    setBankRefusal(undefined);
    setRefusal(undefined);
    giveWay();
  };
  const change = (part: ColumnsStep['typed']) => {
    clear();
    onTyped({...typed, ...part});
  };

  const readDatesAs = async (dateFormat: BankImportDateFormat) => {
    clear();
    const report = reread.attempt();
    setIsRereading(true);
    try {
      await onDateOrder(dateFormat);
    } catch (error) {
      report(error);
    }
    setIsRereading(false);
  };

  const confirm = async () => {
    if (busy || !bankName) return;
    clear();
    const report = attempt();
    setIsSaving(true);
    try {
      await onConfirm({bankName, ...(currencyNeeded ? {currency} : {})});
    } catch (error) {
      const isBankRefused =
        error instanceof HttpError && errorCode(error, ['bank_name_reserved']) !== undefined;
      const words = isBankRefused ? error.message : layoutRefusal(error);
      if (words)
        report(error, {
          said: words,
          show: isBankRefused ? setBankRefusal : setRefusal,
          away: {title: SAVE_FAILED, description: words},
        });
      else report(error);
    }
    setIsSaving(false);
  };

  return (
    <ImportFrame
      setupStep={2}
      title={COLUMNS_TITLE}
      art={<ImportBankMark size='way' bank={pickedBank(bankId)} />}
      description={<FileWords files={[files[step.file - 1]]}>{previewWords(preview)}</FileWords>}
      side={
        <>
          <div className='pb-3'>
            {proposal.dateCheck ? (
              <DateQuestion
                proposal={proposal}
                busy={busy}
                isReading={isRereading}
                failure={reread.inPlace}
                onAnswer={(dateFormat) => void readDatesAs(dateFormat)}
              />
            ) : (
              <DateReadings
                reading={readDate(proposal.dateExample, mapping.dateFormat)}
                counts={countsDays(proposal.dateExample)}
              />
            )}
            {proposal.endCheck && (
              <div role='note' aria-label='End of file check'>
                <FormMessage message={{kind: 'warning', text: END_CHECK_COPY[proposal.endCheck]}} />
              </div>
            )}
          </div>
          <PreviewTotals
            preview={preview}
            currency={currencyNeeded ? currency : null}
            ruled={countsDays(proposal.dateExample)}
          />
        </>
      }
      body={
        <>
          <StepHint id={listId}>{PREVIEW_COPY}</StepHint>
          <AmountsVisible />
          <PreviewList
            asInFile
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
            className='grid grid-cols-1 gap-4 pt-2'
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
              banks={banks}
              choice={bankChoice}
              onChoice={(bank) => change({bank})}
              otherName={otherBankName}
              onOtherName={(name) => change({otherBankName: name})}
              refusal={bankRefusal}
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
          <StepAction message={said ? {kind: 'failure', text: said} : null} room={inPlace.room}>
            <Button
              type='submit'
              form={formId}
              disabled={!bankName}
              busy={busy}
              busyLabel={isReading || isRereading ? readingWords(files) : 'Saving…'}
            >
              Looks right
            </Button>
          </StepAction>
          <Button variant='text' locked={busy} onClick={onChangeColumns}>
            Change columns
          </Button>
        </div>
      }
    />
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
      search={CURRENCY_SEARCH}
    />
  );
}
