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
import {CountryFlag} from '@/features/banking/components/country-flag';
import {wasToasted} from '@/utils/api';
import {browserRegion} from '@/utils/countries';

import {useBankRequest} from '../api/use-bank-request';
import {BANK_REQUEST_FILE_TYPE_LABELS} from '../utils/bank-request';
import {
  PICKER_COUNTRY_OPTIONS,
  type PickedBankId,
  isPickerCountry,
  pickedBank,
} from '../utils/picked-bank';
import {ImportFrame} from './import-frame';

export const TELL_US_TITLE = 'Tell us your bank';
const COUNTRIES = PICKER_COUNTRY_OPTIONS.map(({code, label}) => ({
  value: code,
  label,
  keywords: code,
  mark: <CountryFlag code={code} />,
}));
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
  const [failed, setFailed] = useState(false);
  const {country, fileTypes} = draft;
  const bankName = bankNameSpelling(draft.bankName);
  const request =
    bankName.length > 0 && country !== null && fileTypes.length > 0
      ? {bankName, country, fileTypes}
      : null;
  const change = (part: Partial<typeof draft>) => !isPending && setDraft({...draft, ...part});

  const send = async () => {
    if (!request || isPending) return;
    setFailed(false);
    try {
      await sendBankRequest(request);
      onSent();
    } catch (error) {
      if (!wasToasted(error)) setFailed(true);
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
              disabled={isPending}
              value={country}
              placeholder='Choose a country'
              onValueChange={(next) => change({country: next})}
              options={COUNTRIES}
              search={{
                label: 'Search countries',
                noMatch: (name) => `No country called "${name}"`,
              }}
            />
          </div>
          <div role='group' aria-labelledby={typesId} aria-disabled={isPending || undefined}>
            <span id={typesId} className='block pb-1.5 font-text text-field-label text-ink-quiet'>
              Files it lets you download
            </span>
            {BANK_REQUEST_FILE_TYPES.map((type) => (
              <Checkbox
                key={type}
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
            Your file isn&apos;t sent. Only the bank&apos;s name, country and file type are. You
            won&apos;t get a reply.
          </p>
        </form>
      }
      foot={
        <div className='w-full'>
          <FormMessage
            message={
              failed ? {kind: 'failure', text: "Couldn't send this. Try again in a moment."} : null
            }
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
