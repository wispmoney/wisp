import type {PersonalAccessToken} from '@wisp/contracts';
import {differenceInCalendarDays, isPast, isToday, isYesterday} from 'date-fns';
import {CircleAlert, KeyRound} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {PendingLabel} from '@/components/shared/pending-label';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {ACCOUNT_TILE} from '@/features/banking/components/account-tiles';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {useRevokePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {formatDay, formatMoment} from '../../utils/format-settings-date';
import {DetailHeader, DetailRow, DetailRows} from '../detail-sheet';

const EXPIRES_SOON_DAYS = 14;
const REVOKE_FAILED = "Couldn't revoke the token. Try again.";

/** A token in the transaction-row shape; Revoke asks first, over Settings, showing which token it is. */
export function AccessTokenCard({token}: {token: PersonalAccessToken}) {
  const expired = token.expiresAt !== null && isPast(new Date(token.expiresAt));
  const expiresSoon =
    token.expiresAt !== null &&
    differenceInCalendarDays(new Date(token.expiresAt), new Date()) <= EXPIRES_SOON_DAYS;
  const [open, setOpen] = useState(false);
  // Read when a revoke fails: the confirmation may have closed while it ran, and then only a toast can say so.
  const openRef = useRef(false);
  useEffect(
    () => () => {
      openRef.current = false;
    },
    [],
  );
  const changeOpen = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
  };
  const revoke = useRevokePersonalAccessToken();
  const confirm = async () => {
    try {
      await revoke.mutateAsync(token.id);
      changeOpen(false);
    } catch (error) {
      if (!openRef.current && !wasToasted(error)) toast.error(REVOKE_FAILED);
    }
  };

  return (
    <li
      className='flex min-h-14 flex-wrap items-center gap-x-3 border-b border-border/60 py-2'
      data-testid='access-token-row'
    >
      <span aria-hidden='true' className={ACCOUNT_TILE}>
        <KeyRound className='size-4' data-testid='access-token-icon' />
      </span>
      <span className='min-w-36 flex-1'>
        <span className='block text-body wrap-anywhere'>{token.name}</span>
        <span className='block text-body-small text-muted-foreground'>
          {/* A phone has room for one of the two: the use, until the expiry is what needs attention. */}
          <span data-testid='access-token-usage' className={cn(expiresSoon && 'max-sm:hidden')}>
            {token.lastUsedAt ? `Last used ${lastUsed(token.lastUsedAt)}` : 'Never used'}
          </span>
          {token.expiresAt !== null && (
            <span className={cn(!expiresSoon && 'max-sm:hidden')}>
              <span aria-hidden='true' className='max-sm:hidden'>
                {' '}
                ·{' '}
              </span>
              <TokenExpiry expiresAt={token.expiresAt} expired={expired} short />
            </span>
          )}
        </span>
      </span>
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          if (!revoke.isPending) revoke.reset();
          changeOpen(next);
        }}
      >
        <ResponsiveDialogTrigger asChild>
          <TextAction
            destructive
            className='-mr-2 ml-auto shrink-0'
            aria-label={`Revoke ${token.name}`}
            data-testid='revoke-token-button'
          >
            Revoke
          </TextAction>
        </ResponsiveDialogTrigger>
        <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
          <DetailHeader
            icon={<KeyRound />}
            title={`Revoke ${token.name}?`}
            status='Any tool using this token loses access immediately.'
          />
          <ResponsiveDialogBody className='grid gap-4'>
            <DetailRows>
              <DetailRow label='Starts with'>
                <span className='font-mono'>{token.prefix}…</span>
              </DetailRow>
              <DetailRow label='Created'>{formatMoment(token.createdAt)}</DetailRow>
              <DetailRow label='Last used'>
                {token.lastUsedAt ? formatMoment(token.lastUsedAt) : 'Never used'}
              </DetailRow>
              <DetailRow label='Expires'>
                {token.expiresAt === null ? (
                  'Never'
                ) : (
                  <TokenExpiry expiresAt={token.expiresAt} expired={expired} />
                )}
              </DetailRow>
            </DetailRows>
            {revoke.isError && !wasToasted(revoke.error) && (
              <Alert role='alert' variant='destructive'>
                <CircleAlert aria-hidden='true' />
                <AlertDescription>{REVOKE_FAILED}</AlertDescription>
              </Alert>
            )}
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter className='flex gap-4'>
            <Button
              variant='destructive'
              disabled={revoke.isPending}
              onClick={() => void confirm()}
              className='order-1 md:order-2'
            >
              {revoke.isPending ? <PendingLabel>Revoking…</PendingLabel> : 'Revoke token'}
            </Button>
            <ResponsiveDialogClose asChild className='order-2 md:order-1'>
              <Button variant='outline' type='button'>
                {revoke.isPending ? 'Close' : 'Cancel'}
              </Button>
            </ResponsiveDialogClose>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </li>
  );
}

function lastUsed(value: string) {
  const date = new Date(value);
  if (isToday(date)) return 'today';
  if (isYesterday(date)) return 'yesterday';
  return formatDay(date);
}

function expiryLabel(expiresAt: string, expired: boolean, short: boolean) {
  if (expired && short) return 'Expired';
  if (expired) return `Expired ${formatDay(expiresAt)}`;
  if (short) return `Expires ${formatDay(expiresAt)}`;
  return formatDay(expiresAt);
}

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
    <span data-testid='access-token-expiry' className={expired ? 'text-destructive' : undefined}>
      {expiryLabel(expiresAt, expired, short)}
    </span>
  );
}
