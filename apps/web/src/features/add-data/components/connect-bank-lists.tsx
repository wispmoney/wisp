import type {BankConnectionAspsp} from '@wisp/contracts';
import {useState} from 'react';

import {ChoiceStep} from '@/components/core/choice';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {SearchList} from '@/components/core/search-list';
import {BankWordmark} from '@/features/banking/components/bank-wordmark';
import {CountryFlag} from '@/features/banking/components/country-flag';
import {countOf} from '@/features/banking/components/picker-parts';
import {cn} from '@/utils/cn';
import {matchesSearch} from '@/utils/text-search';

export type CountryOption = {code: string; label: string; bankCount: number};

export function BankList({
  country,
  banks,
  search,
  onSearch,
  onChangeCountry,
  onSelect,
}: {
  country: CountryOption;
  banks: BankConnectionAspsp[];
  search: string;
  onSearch: (search: string) => void;
  onChangeCountry: () => void;
  onSelect: (bank: BankConnectionAspsp) => void;
}) {
  const items = banks
    .filter((bank) => matchesSearch(bank.name, search))
    .map((bank) => ({
      value: bank.name,
      label: bank.name,
      mark: <BankWordmark bank={bank} />,
    }));
  return (
    <>
      <ChoiceStep
        icon={<CountryFlag code={country.code} />}
        label={country.label}
        value='Change'
        empty={null}
        className='mb-2'
        onClick={onChangeCountry}
      />
      <SearchList
        leadsOn
        clearable
        label={`Search ${countOf(banks.length, 'bank', 'banks')}`}
        defaultQuery={search}
        onQueryChange={onSearch}
        items={items}
        empty={`No bank called "${search}" in ${country.label}`}
        value={null}
        onValueChange={(name) => onSelect(banks.find((bank) => bank.name === name)!)}
      />
    </>
  );
}

export function CountryList({
  countries,
  selected,
  onSelect,
}: {
  countries: CountryOption[];
  selected: string;
  onSelect: (code: string) => void;
}) {
  const [query, setQuery] = useState('');
  return (
    <SearchList
      clearable
      label={`Search ${countOf(countries.length, 'country', 'countries')}`}
      onQueryChange={setQuery}
      items={countries
        .filter(({code, label}) => matchesSearch(`${label} ${code}`, query))
        .map(({code, label, bankCount}) => ({
          value: code,
          label,
          mark: <CountryFlag code={code} />,
          note: countOf(bankCount, 'bank', 'banks'),
        }))}
      empty={`No country called "${query}"`}
      value={selected}
      onValueChange={onSelect}
    />
  );
}

const BONE_ROW = 'flex min-h-choice items-center gap-3 py-1.5 font-text text-choice';
const NAME_WIDTHS = ['w-32', 'w-40', 'w-24', 'w-36', 'w-28', 'w-44', 'w-32', 'w-24'];

export function BankListBones() {
  return (
    <div role='status'>
      <span className='sr-only font-text'>Loading banks…</span>
      <div aria-hidden>
        <span className={cn(BONE_ROW, 'mb-2 border-b border-rule')}>
          <LineBone className='h-5.25 w-7 rounded-check' />
          <WordBone className='w-24' />
        </span>
        <span className='mb-1.5 block h-field rounded-field bg-surface motion-safe:animate-breathe' />
        {NAME_WIDTHS.map((width, index) => (
          <span key={index} className={BONE_ROW}>
            <LineBone className='h-bank-plate-height w-bank-plate rounded-field' />
            <WordBone className={width} />
          </span>
        ))}
      </div>
    </div>
  );
}
