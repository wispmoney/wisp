import type {PersonalAccessToken} from '@wisp/contracts';
import {differenceInCalendarDays, isPast, isToday, isYesterday} from 'date-fns';
import {KeyRound} from 'lucide-react';
import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {FailedLoad, FailedLoadRoom} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {Mark} from '@/components/core/mark';
import {PropertyGroup} from '@/components/core/property-row';
import {Row} from '@/components/core/row';
import {type BoneRows, RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {shortDate} from '@/features/banking/utils/account-freshness';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {DOT} from '@/utils/dotted';

import {useRowQuestion} from '../use-row-question';
import {RevokeTokenDialog} from './revoke-token-dialog';
import {useOpenCreateToken} from './use-open-create-token';

const EXPIRES_SOON_DAYS = 14;
const LOAD_FAILED = "Couldn't load access tokens";
const NO_TOKENS = 'No access tokens yet';
const TOKEN_WORDS: BoneRows = [{title: 'Example integration', detail: 'Last used yesterday'}];

function lastUse(lastUsedAt: string | null) {
  if (!lastUsedAt) return 'Never used';
  const date = new Date(lastUsedAt);
  if (isToday(date)) return 'Last used today';
  if (isYesterday(date)) return 'Last used yesterday';
  return `Last used ${shortDate(lastUsedAt)}`;
}

function TokenState({token: {lastUsedAt, expiresAt}}: {token: PersonalAccessToken}) {
  if (expiresAt === null) return lastUse(lastUsedAt);
  const date = new Date(expiresAt);
  const isSoon = differenceInCalendarDays(date, new Date()) <= EXPIRES_SOON_DAYS;
  return (
    <>
      <span className={cn(isSoon && 'max-wide:hidden')}>{lastUse(lastUsedAt)}</span>
      <span className='max-wide:hidden'>{DOT}</span>
      <span className={cn(!isSoon && 'max-wide:hidden', isPast(date) && 'text-negative')}>
        {isPast(date) ? 'Expired' : `Expires ${shortDate(expiresAt)}`}
      </span>
    </>
  );
}

export function TokenList({
  tokens,
  size,
  failure,
}: {
  tokens: readonly PersonalAccessToken[] | undefined;
  size: number;
  failure: Failure | undefined;
}) {
  const openCreate = useOpenCreateToken();
  const create = useRef<HTMLButtonElement>(null);
  const {list, asked, ask, dialog} = useRowQuestion<PersonalAccessToken>(create);

  const content = () => {
    if (!tokens && failure) return <FailedLoad size='line' title={LOAD_FAILED} failure={failure} />;
    if (!tokens)
      return (
        <div role='status'>
          <span className='sr-only'>Loading access tokens</span>
          {size === 0 ? (
            <EmptyText title={<WordBone words={NO_TOKENS} />} />
          ) : (
            <RowBones look='wrapped' rows={TOKEN_WORDS} count={size} />
          )}
        </div>
      );
    return tokens.length === 0 ? (
      <EmptyText title={NO_TOKENS} />
    ) : (
      <RowList ref={list}>
        {tokens.map((token, index) => (
          <li key={token.id}>
            <Row
              look='wrapped'
              leading={<Mark icon={<KeyRound />} />}
              title={
                <>
                  <span className='sr-only'>Delete </span>
                  {token.name}
                </>
              }
              detail={<TokenState token={token} />}
              onClick={(event) => ask(event, token, index)}
            />
          </li>
        ))}
      </RowList>
    );
  };
  return (
    <>
      <PropertyGroup
        title='Access tokens'
        detail="An AI tool can read your accounts, transactions and tags, but can't change anything."
        action={
          <Button ref={create} variant='text' onClick={(event) => openCreate(event)}>
            New token
          </Button>
        }
      >
        <HoldRoom
          room={[
            <RowBones
              key='rows'
              still
              look='wrapped'
              rows={TOKEN_WORDS}
              count={Math.max(size, 1)}
            />,
            <FailedLoadRoom key='failed' title={LOAD_FAILED} />,
          ]}
        >
          {content()}
        </HoldRoom>
      </PropertyGroup>
      {asked && <RevokeTokenDialog token={asked} {...dialog} />}
    </>
  );
}
