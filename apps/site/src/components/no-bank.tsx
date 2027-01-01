import {Fragment} from 'react';

import {Button, ButtonLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {NoMatches} from '@/components/core/no-matches';

import {countryInSentence} from '../banks/countries';
import {ANY_BANK_STEPS} from './bank-row';

const GetAFile = () => (
  <div className='basis-full pt-3 pb-2'>
    <ButtonLink tone='ink' width='content' href={ANY_BANK_STEPS}>
      See how to get a file
    </ButtonLink>
  </div>
);

type NoCountryProps = {country: string; showsSync: boolean};

export const countryTitle = ({country, showsSync}: NoCountryProps) =>
  `${showsSync ? 'No bank sync in' : 'No tested banks yet in'} ${countryInSentence(country)}`;

export const NoCountry = (props: NoCountryProps) => (
  <EmptyText
    title={countryTitle(props)}
    detail='Statement files still work. You can add a CSV or Excel export from any bank there.'
    step={<GetAFile />}
  />
);

type NoBankProps = {
  query: string;
  country: string | undefined;
  close: readonly string[];
  onSearch: (name: string) => void;
  onSearchEverywhere: (() => void) | undefined;
};

const wordsBefore = (index: number, count: number) => {
  if (index === 0) return 'Did you mean ';
  return index === count - 1 ? ' or ' : ', ';
};

export const didYouMean = (names: readonly string[]) =>
  names.length > 0 &&
  `${names.map((name, index) => wordsBefore(index, names.length) + name).join('')}?`;

export const NoBank = ({query, country, close, onSearch, onSearchEverywhere}: NoBankProps) => (
  <NoMatches
    size='section'
    searched={{query, what: 'bank', place: country && ` in ${countryInSentence(country)}`}}
    help={
      <>
        {close.length > 0 && (
          <span className='block pb-1 text-copy text-ink'>
            {close.map((name, index) => (
              <Fragment key={name}>
                {wordsBefore(index, close.length)}
                <Button variant='sentence' onClick={() => onSearch(name)}>
                  {name}
                </Button>
              </Fragment>
            ))}
            ?
          </span>
        )}
        A bank that is missing here can still work, with a CSV or Excel export.
      </>
    }
    step={
      <>
        {onSearchEverywhere && (
          <Button variant='text' onClick={onSearchEverywhere}>
            Search all countries
          </Button>
        )}
        <GetAFile />
      </>
    }
  />
);
