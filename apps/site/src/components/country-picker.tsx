import {useMemo} from 'react';

import {SelectField} from '@/components/core/select-field';
import {CountryFlag} from '@/features/banking/components/country-flag';

import type {FinderCountry} from '../banks/find-banks';
import {EverywhereMark} from './everywhere-mark';

const EVERYWHERE = 'all';
const SEARCH = {
  label: 'Country or code',
  what: 'country',
  help: 'Try its name or its code, such as NL.',
};

type CountryPickerProps = {
  countries: FinderCountry[];
  value: string | null;
  onValueChange: (code: string | null) => void;
};

export default function CountryPicker({countries, value, onValueChange}: CountryPickerProps) {
  const options = useMemo(
    () => [
      {
        value: EVERYWHERE,
        label: 'All countries',
        mark: <EverywhereMark />,
      },
      ...countries.map(({code, name, own, other}) => ({
        value: code,
        label: name,
        keywords: [code, ...own, ...other].join(' '),
        mark: <CountryFlag code={code} />,
        note: [own.join(' / '), code].filter(Boolean).join(' · '),
      })),
    ],
    [countries],
  );
  return (
    <SelectField
      look='bar'
      label='Country'
      value={value ?? EVERYWHERE}
      options={options}
      search={SEARCH}
      onValueChange={(next) => onValueChange(next === EVERYWHERE ? null : next)}
    />
  );
}
