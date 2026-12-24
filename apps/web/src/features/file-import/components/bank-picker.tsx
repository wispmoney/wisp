import {type Bank, OTHER_BANK_EXPORT_TEXT, OTHER_BANK_ID} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {useState} from 'react';

import {TextAction} from '@/components/shared/text-action';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankWordmark} from '@/features/banking/components/bank-wordmark';
import {CountryButton, List, ROW, SearchField} from '@/features/banking/components/picker-parts';
import {catalogMatch} from '@/features/banking/utils/listed-banks';
import {countryName} from '@/utils/countries';

import {UNTESTED_NOTE, bankWhere, pickedBank, pickerBanks} from '../utils/picked-bank';

function PickerLogo({bank}: {bank: Bank | null}) {
  const {supportedBanks} = useGetSupportedBanks(true);
  const match = bank && supportedBanks ? catalogMatch(bank, supportedBanks) : undefined;
  return <BankWordmark bank={{name: '', logo: match?.logo, logoUrl: match?.logoUrl}} />;
}

/** apps/web/docs/frontend-conventions.md, "Phone layouts": its host focuses itself on open, never this search field. */
export function BankPicker({
  country,
  onChangeCountry,
  onPick,
}: {
  country: string;
  onChangeCountry: () => void;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const banks = pickerBanks(country, query);
  const label = countryName(country);
  return (
    <div className='flex min-h-0 flex-col max-md:h-[min(68dvh,--spacing(128))] md:flex-1'>
      <CountryButton
        code={country}
        label={label}
        onClick={onChangeCountry}
        testId='bank-import-country'
      />
      <SearchField
        value={query}
        onChange={setQuery}
        label='Search banks in every country'
        placeholder='Search all banks'
      />
      <List empty={null}>
        {banks.map((bank) => (
          <li key={bank.id}>
            <BankRow
              bank={bank}
              where={bank.country === country && !query.trim() ? null : bankWhere(bank)}
              onPick={onPick}
            />
          </li>
        ))}
        {banks.length === 0 && (
          <li className='px-2 py-6 text-center text-body-small text-muted-foreground'>
            No listed bank called &quot;{query.trim()}&quot;
          </li>
        )}
        <li className='mt-2 border-t pt-2'>
          <button type='button' className={ROW} onClick={() => onPick(OTHER_BANK_ID)}>
            <PickerLogo bank={null} />
            <span className='min-w-0'>
              <span className='block text-body'>Another bank</span>
              <span className='block text-body-small text-muted-foreground'>
                Steps that work for most banks
              </span>
            </span>
            <ChevronRight aria-hidden='true' className='size-4 text-muted-foreground' />
          </button>
        </li>
      </List>
    </div>
  );
}

function BankRow({
  bank,
  where,
  onPick,
}: {
  bank: Bank;
  where: string | null;
  onPick: (id: string) => void;
}) {
  return (
    <button type='button' className={ROW} onClick={() => onPick(bank.id)}>
      <PickerLogo bank={bank} />
      <span className='min-w-0'>
        <span className='block text-body wrap-anywhere'>{bank.name}</span>
        {where && <span className='block text-body-small text-muted-foreground'>{where}</span>}
      </span>
      <ChevronRight aria-hidden='true' className='size-4 text-muted-foreground' />
    </button>
  );
}

export function BankExportSteps({bankId, onChange}: {bankId: string; onChange?: () => void}) {
  const bank = pickedBank(bankId);
  return (
    <section aria-label='Your bank' className='grid grid-cols-1 gap-3'>
      <div className='flex items-center gap-3'>
        <PickerLogo bank={bank} />
        <div className='min-w-0 flex-1'>
          <p className='text-body font-medium wrap-anywhere'>{bank?.name ?? 'Another bank'}</p>
          {bank && <p className='text-body-small text-muted-foreground'>{bankWhere(bank)}</p>}
        </div>
        {onChange && (
          <TextAction type='button' aria-label='Change bank' onClick={onChange} className='-mr-2'>
            Change
          </TextAction>
        )}
      </div>
      {bank ? (
        <>
          <ol
            aria-label={`How to get the file from ${bank.name}`}
            className='grid list-decimal gap-1.5 pl-5 text-body marker:text-muted-foreground'
          >
            {bank.exportSteps.steps.map((step) => (
              <li key={step} className='pl-1 text-pretty'>
                {step}
              </li>
            ))}
          </ol>
          <p className='text-body text-pretty'>
            <span className='font-medium'>The file to choose:</span> {bank.exportSteps.file}
          </p>
          {bank.status === 'unverified' && (
            <p className='text-body-small text-pretty text-muted-foreground'>{UNTESTED_NOTE}</p>
          )}
        </>
      ) : (
        <p className='text-body text-pretty'>{OTHER_BANK_EXPORT_TEXT}</p>
      )}
    </section>
  );
}
