import {OTHER_BANK_ID, bankShortName} from '@wisp/contracts';

import {NoMatches} from '@/components/core/no-matches';
import {BELOW_STEP_TOP} from '@/components/core/pinned-search';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {BankFinder} from '@/features/banking/components/bank-finder';
import {type BankSearch, searchesEverywhere} from '@/features/banking/utils/bank-search';
import {countryOptions} from '@/features/banking/utils/country-options';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {cn} from '@/utils/cn';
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
  return (
    <ImportFrame
      setupStep={1}
      title='Find your bank'
      body={
        <>
          <YourBanks onPick={props.onPick} />
          <AllBanks {...props} />
        </>
      }
    />
  );
}

function YourBanks({onPick}: Pick<FindBankStepProps, 'onPick'>) {
  const {own, room, ref, content, minHeight} = useOwnBanks();
  if (room === 0) return null;
  const rest = room - (own?.length ?? 0);
  return (
    <section
      ref={ref}
      aria-label='Your banks'
      aria-busy={own === undefined || undefined}
      className={cn(own?.length === 0 && 'invisible')}
      style={{minHeight}}
    >
      <div ref={content} className='pb-3.5'>
        <h2 className='font-text text-detail text-ink-quiet'>Your banks</h2>
        <div>
          {own?.map(({bank, importedAt}) => (
            <Row
              key={bank.id}
              look='way'
              leading={<ImportBankMark size='way' bank={bank} />}
              title={bankShortName(bank)}
              detail={lastImported(importedAt)}
              onClick={() => onPick(bank.id)}
            />
          ))}
          <div className={cn(own && 'invisible')}>
            {Array.from({length: rest}, (_, index) => (
              <WayBone key={index} title='Example Bank' detail={lastImported('2026-09-28')} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const lastImported = (at: string) => `Last imported ${formatBankTransactionCompactDate(at)}`;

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
        noMatch={
          banks.length === 0
            ? (clear) => (
                <NoMatches
                  size='section'
                  searched={{query, what: 'bank', place}}
                  help={ELSE}
                  onClear={clear}
                />
              )
            : null
        }
        onPick={onPick}
      />
    </div>
  );
}
