import type {PersonalAccessToken} from '@wisp/contracts';
import {format, isPast, isToday, isYesterday} from 'date-fns';
import {ChevronRight, KeyRound} from 'lucide-react';

import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';

import {formatDay, formatMoment} from '../../utils/format-settings-date';
import {DetailHeader, DetailRow, DetailRows} from '../detail-sheet';
import {RevokeTokenDialog} from './revoke-token-dialog';

export function AccessTokenCard({token}: {token: PersonalAccessToken}) {
  const expired = token.expiresAt !== null && isPast(new Date(token.expiresAt));

  return (
    <ResponsiveDialog>
      <ResponsiveDialogTrigger asChild>
        <button
          type='button'
          aria-label={`View ${token.name}`}
          className='flex min-h-16 w-full touch-manipulation items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
          data-testid='access-token-row'
        >
          <KeyRound
            className='size-5 shrink-0 text-muted-foreground'
            aria-hidden='true'
            data-testid='access-token-icon'
          />
          <span className='min-w-0 flex-1'>
            <span className='block truncate text-body font-medium'>{token.name}</span>
            <span className='mt-0.5 flex min-w-0 items-center gap-1.5 text-body-small text-muted-foreground'>
              <span className='min-w-0 truncate' data-testid='access-token-usage'>
                {token.lastUsedAt ? `Last used ${lastUsed(token.lastUsedAt)}` : 'Never used'}
              </span>
              {token.expiresAt !== null && (
                <>
                  <span aria-hidden='true'>·</span>
                  <TokenExpiry expiresAt={token.expiresAt} expired={expired} short />
                </>
              )}
            </span>
          </span>
          <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
        </button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='close' className='md:max-w-md'>
        <DetailHeader
          icon={<KeyRound />}
          title={token.name}
          status={
            <>
              Read-only ·{' '}
              {token.expiresAt === null ? (
                'Never expires'
              ) : (
                <TokenExpiry expiresAt={token.expiresAt} expired={expired} />
              )}
            </>
          }
        />
        <ResponsiveDialogBody>
          <DetailRows>
            <DetailRow label='Starts with'>
              <span className='font-mono'>{token.prefix}…</span>
            </DetailRow>
            <DetailRow label='Created'>{formatMoment(token.createdAt)}</DetailRow>
            <DetailRow label='Last used'>
              {token.lastUsedAt ? formatMoment(token.lastUsedAt) : 'Never used'}
            </DetailRow>
          </DetailRows>
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <RevokeTokenDialog token={token} />
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function lastUsed(value: string) {
  const date = new Date(value);
  if (isToday(date)) return 'today';
  if (isYesterday(date)) return 'yesterday';
  return formatDay(date);
}

/** When the token stops working; an expired one in red. The row's short form drops the date once it has passed. */
function TokenExpiry({
  expiresAt,
  expired,
  short = false,
}: {
  expiresAt: string;
  expired: boolean;
  short?: boolean;
}) {
  return (
    <span
      data-testid='access-token-expiry'
      title={format(new Date(expiresAt), 'd MMM yyyy, HH:mm')}
      className={expired ? 'shrink-0 text-destructive' : 'shrink-0'}
    >
      {expired
        ? short
          ? 'Expired'
          : `Expired ${formatDay(expiresAt)}`
        : `Expires ${formatDay(expiresAt)}`}
    </span>
  );
}
