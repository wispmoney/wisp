import {Fragment} from 'react';

import {Button, ButtonLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {NoMatches} from '@/components/core/no-matches';

import {countryInSentence} from '../banks/countries';
import {ANY_BANK} from './bank-link';

const FILES_STILL_WORK = 'You can add any bank with statement files, in any country.';

const GetAFile = () => (
  <div className='basis-full pt-3'>
    <ButtonLink tone='ink' width='content' href={ANY_BANK}>
      See how to get a file
    </ButtonLink>
  </div>
);

type NoCountryProps = {country: string; showsSync: boolean};

export const countryTitle = ({country, showsSync}: NoCountryProps) =>
  `${showsSync ? 'No bank sync in' : 'No tested banks yet in'} ${countryInSentence(country)}`;

export const NoCountry = (props: NoCountryProps) => (
  <EmptyText title={countryTitle(props)} detail={FILES_STILL_WORK} step={<GetAFile />} />
);

const wordsBefore = (index: number, count: number) => {
  if (index === 0) return 'Did you mean ';
  return index === count - 1 ? ' or ' : ', ';
};

export const didYouMean = (names: readonly string[]) =>
  names.length > 0 &&
  `${names.map((name, index) => wordsBefore(index, names.length) + name).join('')}?`;

type NoBankProps = {query: string; close: readonly string[]; onSearch: (name: string) => void};

export const NoBank = ({query, close, onSearch}: NoBankProps) => (
  <NoMatches
    size='section'
    searched={{query, what: 'bank'}}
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
        {FILES_STILL_WORK}
      </>
    }
    step={<GetAFile />}
  />
);
