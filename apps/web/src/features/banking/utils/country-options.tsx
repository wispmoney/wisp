import type {SearchItem} from '@/components/core/search-list';
import {countLabel} from '@/utils/count-label';
import {countryName} from '@/utils/countries';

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
