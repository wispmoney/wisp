import type {PersonalAccessToken} from '@wisp/contracts';
import {format, isPast, isToday, isYesterday} from 'date-fns';
import {ChevronRight, KeyRound} from 'lucide-react';
import {ReactNode} from 'react';

import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {cn} from '@/utils/cn';

import {RevokeTokenDialog} from './revoke-token-dialog';

export function AccessTokenCard({token}: {token: PersonalAccessToken}) {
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
            <span
              className='mt-0.5 block truncate text-body-small text-muted-foreground'
              data-testid='access-token-usage'
            >
              {token.lastUsedAt ? `Last used ${lastUsed(token.lastUsedAt)}` : 'Never used'}
            </span>
          </span>
          <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
        </button>
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='close' aria-describedby={undefined} className='md:max-w-md'>
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle className='wrap-anywhere'>{token.name}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <dl className='divide-y text-body'>
            <TokenDetail label='Token prefix'>
              <span className='font-mono'>{token.prefix}…</span>
            </TokenDetail>
            <TokenDetail label='Permissions'>Read-only</TokenDetail>
            <TokenDetail label='Created'>{formatTimestamp(token.createdAt)}</TokenDetail>
            <TokenDetail label='Last used'>
              {token.lastUsedAt ? formatTimestamp(token.lastUsedAt) : 'Never used'}
            </TokenDetail>
            <TokenDetail label='Expiration'>
              <TokenExpiry expiresAt={token.expiresAt} />
            </TokenDetail>
          </dl>
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <RevokeTokenDialog token={token} triggerVariant='destructive' />
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function TokenDetail({label, children}: {label: string; children: ReactNode}) {
  return (
    <div className='grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 py-3'>
      <dt className='text-muted-foreground'>{label}</dt>
      <dd className='text-right wrap-anywhere'>{children}</dd>
    </div>
  );
}

const formatTimestamp = (value: string) => format(new Date(value), 'd MMM yyyy, HH:mm');

function lastUsed(value: string) {
  const date = new Date(value);
  if (isToday(date)) return 'today';
  if (isYesterday(date)) return 'yesterday';
  return format(date, 'd MMM yyyy');
}

function TokenExpiry({expiresAt}: {expiresAt: string | null}) {
  const expired = expiresAt !== null && isPast(new Date(expiresAt));
  return (
    <span data-testid='access-token-expiry' className={cn(expired && 'text-destructive')}>
      {expiresAt === null
        ? 'No expiration'
        : `${expired ? 'Expired ' : ''}${formatTimestamp(expiresAt)}`}
    </span>
  );
}
