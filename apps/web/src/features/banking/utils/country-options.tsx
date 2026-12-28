import type {SearchItem} from '@/components/core/search-list';
import {countryName} from '@/utils/countries';
import {countLabel} from '@/utils/counts';

import {CountryFlag} from '../components/country-flag';

export const countryOptions = (countries: Iterable<readonly [code: string, banks?: number]>) =>
  [...countries]
    .map(([code, count]) => ({
      value: code,
      label: countryName(code),
      keywords: code,
      mark: <CountryFlag code={code} />,
      note: count === undefined ? undefined : countLabel(count, 'bank'),
    }))
    .sort((left, right) => left.label.localeCompare(right.label)) satisfies SearchItem[];
