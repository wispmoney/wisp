import type {PersonalAccessToken} from '@wisp/contracts';
import {differenceInCalendarDays, isPast, isToday, isYesterday} from 'date-fns';
import {KeyRound} from 'lucide-react';
import {type MouseEvent, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {Mark} from '@/components/core/mark';
import {PropertyGroup} from '@/components/core/property-row';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import type {Failure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {canTakeFocusBack} from '@/utils/is-shown';

import {formatDay} from '../../utils/format-settings-date';
import {RevokeTokenDialog} from './revoke-token-dialog';
import {useOpenCreateToken} from './use-open-create-token';

const EXPIRES_SOON_DAYS = 14;
const NO_TOKENS = 'No access tokens yet.';
const TOKEN_WORDS = [{title: 'Example integration', detail: 'Last used yesterday'}];

function lastUse(lastUsedAt: string | null) {
  if (!lastUsedAt) return 'Never used';
  const date = new Date(lastUsedAt);
  if (isToday(date)) return 'Last used today';
  if (isYesterday(date)) return 'Last used yesterday';
  return `Last used ${formatDay(date)}`;
}

function TokenState({token: {lastUsedAt, expiresAt}}: {token: PersonalAccessToken}) {
  if (expiresAt === null) return lastUse(lastUsedAt);
  const date = new Date(expiresAt);
  const isSoon = differenceInCalendarDays(date, new Date()) <= EXPIRES_SOON_DAYS;
  return (
    <>
      <span className={cn(isSoon && 'max-wide:hidden')}>{lastUse(lastUsedAt)}</span>
      <span aria-hidden className='max-wide:hidden'>
        {' · '}
      </span>
      <span className={cn(!isSoon && 'max-wide:hidden', isPast(date) && 'text-negative')}>
        {isPast(date) ? 'Expired' : `Expires ${formatDay(date)}`}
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
  const list = useRef<HTMLUListElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const opener = useRef<{element: HTMLElement; nth: number}>(null);
  const [asked, setAsked] = useState<PersonalAccessToken>();
  const [asks, setAsks] = useState(false);

  const ask = (event: MouseEvent<HTMLButtonElement>, token: PersonalAccessToken, nth: number) => {
    opener.current = {element: event.currentTarget, nth};
    setAsked(token);
    setAsks(true);
  };
  const returnTo = () => {
    if (canTakeFocusBack(opener.current?.element)) return opener.current.element;
    const rows = [...(list.current?.querySelectorAll('button') ?? [])];
    return rows[Math.min(opener.current?.nth ?? 0, rows.length - 1)] ?? create.current;
  };

  const content = () => {
    if (!tokens && failure)
      return <FailedLoad title="Couldn't load access tokens" failure={failure} />;
    if (!tokens)
      return (
        <div role='status'>
          <span className='sr-only'>Loading access tokens</span>
          {size === 0 ? (
            <p className='text-copy'>
              <WordBone words={NO_TOKENS} />
            </p>
          ) : (
            <RowBones look='wrapped' rows={TOKEN_WORDS} count={size} />
          )}
        </div>
      );
    return (
      <>
        {tokens.length === 0 ? (
          <p className='text-copy text-balance text-ink-quiet'>{NO_TOKENS}</p>
        ) : (
          <RowList ref={list}>
            {tokens.map((token, index) => (
              <li key={token.id}>
                <Row
                  look='wrapped'
                  leading={<Mark icon={<KeyRound />} />}
                  title={
                    <>
                      <span className='sr-only'>Revoke </span>
                      {token.name}
                    </>
                  }
                  detail={<TokenState token={token} />}
                  onClick={(event) => ask(event, token, index)}
                />
              </li>
            ))}
          </RowList>
        )}
        {failure && (
          <FailedLoad size='line' title="Couldn't refresh access tokens" failure={failure} />
        )}
      </>
    );
  };
  return (
    <>
      <PropertyGroup
        title='Access tokens'
        detail="Connect an AI tool to ask about your spending. It can read everything in your account, but can't change anything."
        action={
          <Button ref={create} variant='text' onClick={(event) => openCreate(event)}>
            New token
          </Button>
        }
      >
        {content()}
      </PropertyGroup>
      {asked && (
        <RevokeTokenDialog
          token={asked}
          open={asks}
          onClose={() => setAsks(false)}
          returnTo={returnTo}
        />
      )}
    </>
  );
}
