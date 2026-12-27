import type {SearchItem} from '@/components/core/search-list';
import {countryName} from '@/utils/countries';

import {CountryFlag} from '../components/country-flag';
import {countOf} from './count-of';

export const countryOptions = (bankCounts: Iterable<readonly [code: string, banks: number]>) =>
  [...bankCounts]
    .map(([code, count]) => ({
      value: code,
      label: countryName(code),
      keywords: code,
      mark: <CountryFlag code={code} />,
      note: countOf(count, 'bank', 'banks'),
    }))
    .sort((left, right) => left.label.localeCompare(right.label)) satisfies SearchItem[];
