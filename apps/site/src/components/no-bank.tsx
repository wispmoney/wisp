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

type NoBankProps = {query: string; close: readonly string[]; onSearch: (name: string) => void};

export const NoBank = ({query, close, onSearch}: NoBankProps) => (
  <NoMatches
    size='section'
    searched={{query, what: 'bank'}}
    help={
      close.length > 0 ? (
        <span className='flex flex-wrap items-center gap-x-5 text-copy text-ink'>
          Did you mean
          {close.map((name) => (
            <Button key={name} variant='text' onClick={() => onSearch(name)}>
              {name}
            </Button>
          ))}
        </span>
      ) : (
        'A bank that is missing here can still work, with a statement file.'
      )
    }
    step={<GetAFile />}
  />
);
