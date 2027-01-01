import {type Bank, OFFERED_BANKS, bankShortName} from '@wisp/contracts';

import {isLeftOut} from './bank-names';
import {byCountryName, countryName} from './countries';

export const TESTED_BANKS = OFFERED_BANKS.filter(
  ({status, country}) => status === 'verified' && !isLeftOut(country),
);

type Place = Bank['country'];

export const placeName = (place: Place) => (place === null ? 'Any country' : countryName(place));

const countries = new Set(TESTED_BANKS.flatMap(({country}) => country ?? []));
export const PLACES: readonly Place[] = [...[...countries].toSorted(byCountryName), null];

export const testedIn = (place: Place) =>
  TESTED_BANKS.filter(({country}) => country === place).toSorted((left, right) =>
    bankShortName(left).localeCompare(bankShortName(right), 'en'),
  );
