import {expect, test} from '@playwright/test';

import {matchesTimeZone, timeZoneOptions} from '../../src/features/settings/utils/time-zones';

test('lists each time zone once, under the saved name when the browser knows the zone by another, and finds a zone by its old or current name', () => {
  const listedIndiaNames = (current: string) =>
    timeZoneOptions(current)
      .filter(({value}) => value === 'Asia/Kolkata' || value === 'Asia/Calcutta')
      .map(({value}) => value);

  expect(listedIndiaNames('Asia/Kolkata')).toEqual(['Asia/Kolkata']);
  expect(listedIndiaNames('Asia/Calcutta')).toEqual(['Asia/Calcutta']);
  expect(listedIndiaNames('Europe/Amsterdam')).toHaveLength(1);
  expect(timeZoneOptions('Asia/Kathmandu').map(({value}) => value)).not.toContain('Asia/Katmandu');

  const found = (current: string, query: string) =>
    timeZoneOptions(current)
      .filter((option) => matchesTimeZone(option, query))
      .map(({value}) => value);
  expect(found('Asia/Kolkata', 'calcutta')).toEqual(['Asia/Kolkata']);
  expect(found('Asia/Kolkata', 'kolkata')).toEqual(['Asia/Kolkata']);
  expect(found('Europe/Amsterdam', 'kolkata')).toEqual(listedIndiaNames('Europe/Amsterdam'));
  expect(found('Europe/Amsterdam', 'calcutta')).toEqual(listedIndiaNames('Europe/Amsterdam'));
});
