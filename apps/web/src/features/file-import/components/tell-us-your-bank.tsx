import {
  BANK_REQUEST_FILE_TYPES,
  BANK_REQUEST_MAX_NAME_LENGTH,
  type BankRequestFileType,
  bankNameSpelling,
} from '@wisp/contracts';
import {useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {Checkbox} from '@/components/core/checkbox';
import {TextField} from '@/components/core/field';
import {FormMessage} from '@/components/core/form-message';
import {SelectField} from '@/components/core/select-field';
import {countryOptions} from '@/features/banking/utils/country-options';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {NetworkError} from '@/utils/api';
import {browserRegion} from '@/utils/countries';

import {useBankRequest} from '../api/use-bank-request';
import {BANK_REQUEST_FILE_TYPE_LABELS} from '../utils/bank-request';
import {
  PICKER_COUNTRIES,
  type PickedBankId,
  isPickerCountry,
  pickedBank,
} from '../utils/picked-bank';
import {ImportFrame} from './import-frame';

const TELL_US_TITLE = 'Tell us your bank';
const COUNTRIES = countryOptions(PICKER_COUNTRIES.map((code) => [code]));
const HELPS = 'Your answer helps decide which banks and files Wisp reads next.';

function firstDraft(bankId: PickedBankId) {
  const bank = pickedBank(bankId);
  const country =
    bank?.country && isPickerCountry(bank.country) ? bank.country : browserRegion(isPickerCountry);
  return {
    bankName: bank?.name ?? '',
    country: country ?? null,
    fileTypes: [] as BankRequestFileType[],
  };
}

export function TellUsYourBankStep({bankId, onSent}: {bankId: PickedBankId; onSent: () => void}) {
  const formId = useId();
  const typesId = useId();
  const [draft, setDraft] = useState(() => firstDraft(bankId));
  const {sendBankRequest, isPending} = useBankRequest();
  const {failed, inPlace, attempt} = useFailureInPlace("Couldn't send this. Try again.");
  const {country, fileTypes} = draft;
  const bankName = bankNameSpelling(draft.bankName);
  const request = bankName.length > 0 && country !== null ? {bankName, country, fileTypes} : null;
  const change = (part: Partial<typeof draft>) => !isPending && setDraft({...draft, ...part});

  const send = async () => {
    if (!request || isPending) return;
    const reportFailure = attempt();
    try {
      await sendBankRequest(request);
      onSent();
    } catch (error) {
      reportFailure(error instanceof NetworkError ? new NetworkError() : error);
    }
  };

  return (
    <ImportFrame
      title={TELL_US_TITLE}
      description={HELPS}
      body={
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <TextField
            label='Bank name'
            value={draft.bankName}
            maxLength={BANK_REQUEST_MAX_NAME_LENGTH}
            autoComplete='off'
            busy={isPending}
            onChange={(event) => change({bankName: event.target.value})}
          />
          <div className='py-2'>
            <SelectField
              look='text'
              label='Country'
              busy={isPending}
              value={country}
              placeholder='Choose a country'
              onValueChange={(next) => change({country: next})}
              options={COUNTRIES}
              search={{
                label: 'Search countries',
                what: 'country',
              }}
            />
          </div>
          <div role='group' aria-labelledby={typesId}>
            <span id={typesId} className='block pb-1.5 font-text text-field-label text-ink-quiet'>
              Files it lets you download
            </span>
            {BANK_REQUEST_FILE_TYPES.map((type) => (
              <Checkbox
                key={type}
                busy={isPending}
                checked={fileTypes.includes(type)}
                onCheckedChange={(checked) =>
                  change({
                    fileTypes: BANK_REQUEST_FILE_TYPES.filter((other) =>
                      other === type ? checked : fileTypes.includes(other),
                    ),
                  })
                }
              >
                {BANK_REQUEST_FILE_TYPE_LABELS[type]}
              </Checkbox>
            ))}
          </div>
          <p className='pt-3 font-text text-detail text-pretty text-ink-quiet'>
            Your file isn&apos;t sent. Only the bank&apos;s name, country and file type are.
          </p>
        </form>
      }
      foot={
        <div className='w-full'>
          <FormMessage
            message={failed ? {kind: 'failure', text: inPlace.text} : null}
            room={inPlace.room}
          />
          <Button
            type='submit'
            form={formId}
            disabled={!request}
            busy={isPending}
            busyLabel='Sending…'
            failed={failed}
          >
            Send
          </Button>
        </div>
      }
    />
  );
}

export function BankRequestSentStep({onDone}: {onDone: () => void}) {
  return (
    <ImportFrame
      title='Sent'
      description={`${HELPS} You won't get a reply.`}
      foot={<Button onClick={onDone}>Done</Button>}
    />
  );
}
