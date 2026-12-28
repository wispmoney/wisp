import {OTHER_BANK_ID} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {BELOW_STEP_TOP} from '@/components/core/pinned-search';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {BankFinder} from '@/features/banking/components/bank-finder';
import {type BankSearch, searchesEverywhere} from '@/features/banking/utils/bank-search';
import {countryOptions} from '@/features/banking/utils/country-options';
import {bankShortName} from '@/features/banking/utils/listed-banks';
import {useKnownSize} from '@/hooks/use-known-size';
import {countryName} from '@/utils/countries';

import {useOwnBanks} from '../api/use-own-banks';
import {PICKER_BANK_COUNTS, bankWhere, pickerBanks} from '../utils/picked-bank';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';

const COUNTRIES = countryOptions(PICKER_BANK_COUNTS);
const ELSE = 'Choose "Another bank" for steps that work for most banks.';

type FindBankStepProps = {
  country: string;
  onCountry: (code: string) => void;
  search: BankSearch;
  onSearch: (search: BankSearch) => void;
  onPick: (id: string) => void;
};

export function FindBankStep(props: FindBankStepProps) {
  const own = useOwnBanks();
  const ownCount = useKnownSize('own-banks', own?.length) ?? 0;
  return (
    <ImportFrame
      title='Find your bank'
      body={
        <>
          {ownCount > 0 && (
            <section aria-label='Your banks' className='pb-3.5'>
              <h2 className='font-text text-detail text-ink-quiet'>Your banks</h2>
              <div>
                {own
                  ? own.map(({bank, importedAt}) => (
                      <Row
                        key={bank.id}
                        look='way'
                        leading={<ImportBankMark large bank={bank} />}
                        title={bankShortName(bank)}
                        detail={`Last imported ${format(parseISO(importedAt), 'd MMM yyyy')}`}
                        onClick={() => props.onPick(bank.id)}
                      />
                    ))
                  : Array.from({length: ownCount}, (_, index) => <WayBone key={index} />)}
              </div>
            </section>
          )}
          <AllBanks {...props} />
        </>
      }
    />
  );
}

function AllBanks({country, onCountry, search, onSearch, onPick}: FindBankStepProps) {
  const everywhere = searchesEverywhere(search);
  const query = search.query.trim();
  const banks = pickerBanks(everywhere ? null : country, query);
  const place = everywhere ? '' : ` in ${countryName(country)}`;
  return (
    <div className={BELOW_STEP_TOP}>
      <BankFinder
        banks={[
          ...banks.map((bank) => ({
            value: bank.id,
            label: bank.name,
            mark: <ImportBankMark bank={bank} />,
            note: everywhere || bank.country === null ? bankWhere(bank) : undefined,
          })),
          {value: OTHER_BANK_ID, label: 'Another bank', mark: <ImportBankMark bank={null} />},
        ]}
        countries={COUNTRIES}
        country={country}
        onCountry={onCountry}
        search={search}
        onSearch={onSearch}
        noMatch={banks.length === 0 ? `No bank called "${query}"${place}. ${ELSE}` : null}
        onPick={onPick}
      />
    </div>
  );
}
