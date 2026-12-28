import {OTHER_BANK_ID} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {ChoiceBones} from '@/components/core/choice';
import {ListRoom} from '@/components/core/list-room';
import {BELOW_STEP_TOP} from '@/components/core/pinned-search';
import {Row} from '@/components/core/row';
import {BankFinder} from '@/features/banking/components/bank-finder';
import {type BankSearch, searchesEverywhere} from '@/features/banking/utils/bank-search';
import {countryOptions} from '@/features/banking/utils/country-options';
import {bankShortName} from '@/features/banking/utils/listed-banks';
import {countryName} from '@/utils/countries';

import {useOwnBanks} from '../api/use-own-banks';
import {PICKER_BANK_COUNTS, bankWhere, pickerBanks} from '../utils/picked-bank';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';

const COUNTRIES = countryOptions(PICKER_BANK_COUNTS);
const BONES = 9;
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
  return (
    <ImportFrame
      title='Find your bank'
      body={
        own ? (
          <>
            {own.length > 0 && (
              <section aria-label='Your banks' className='pb-3.5'>
                <h2 className='font-text text-detail text-ink-quiet'>Your banks</h2>
                <div>
                  {own.map(({bank, importedAt}) => (
                    <Row
                      key={bank.id}
                      look='way'
                      leading={<ImportBankMark large bank={bank} />}
                      title={bankShortName(bank)}
                      detail={`Last imported ${format(parseISO(importedAt), 'd MMM yyyy')}`}
                      onClick={() => props.onPick(bank.id)}
                    />
                  ))}
                </div>
              </section>
            )}
            <AllBanks {...props} />
          </>
        ) : (
          <ListRoom label='Banks'>
            <ChoiceBones leadsOn label='Loading banks…' count={BONES} />
          </ListRoom>
        )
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
