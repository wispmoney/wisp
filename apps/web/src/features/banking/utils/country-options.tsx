import type {SearchItem} from '@/components/core/search-list';
import {countryName} from '@/utils/countries';

import {CountryFlag} from '../components/country-flag';

export const countryOptions = (bankCounts: Iterable<readonly [code: string, banks: number]>) =>
  [...bankCounts]
    .map(([code, count]) => ({
      value: code,
      label: countryName(code),
      keywords: code,
      mark: <CountryFlag code={code} />,
      note: `${count} ${count === 1 ? 'bank' : 'banks'}`,
    }))
    .sort((left, right) => left.label.localeCompare(right.label)) satisfies SearchItem[];
