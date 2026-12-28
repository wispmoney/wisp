import type {PersonalAccessToken} from '@wisp/contracts';
import {isPast} from 'date-fns';

import {Dialog} from '@/components/core/dialog';
import {PropertyRow} from '@/components/core/property-row';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {useIsOnline} from '@/hooks/use-connection';
import {offlineReason} from '@/utils/offline-reason';

import {useRevokePersonalAccessToken} from '../../api/use-personal-access-tokens';
import {formatMoment} from '../../utils/format-settings-date';
import {useClosesWhileBusy} from '../use-closes-while-busy';

function expiryOf(expiresAt: string | null) {
  if (expiresAt === null) return 'Never';
  if (!isPast(new Date(expiresAt))) return shortDate(expiresAt);
  return <span className='text-negative'>Expired {shortDate(expiresAt)}</span>;
}

export function RevokeTokenDialog({
  token: {id, name, prefix, createdAt, lastUsedAt, expiresAt},
  open,
  onClose,
  returnTo,
}: {
  token: PersonalAccessToken;
  open: boolean;
  onClose: () => void;
  returnTo: () => HTMLElement | null;
}) {
  const online = useIsOnline();
  const {revokeToken, isRevoking} = useRevokePersonalAccessToken();
  const {failure, close, run} = useClosesWhileBusy({
    asked: id,
    open,
    failed: "Couldn't revoke the token. Try again.",
    onClose,
  });
  return (
    <Dialog
      negative
      open={open}
      onOpenChange={(next) => !next && close()}
      title={`Revoke ${name}?`}
      detail='Any tool using this token loses access immediately.'
      confirm='Revoke token'
      whyOff={online ? undefined : offlineReason('revoke')}
      busy={isRevoking(id)}
      busyLabel='Revoking…'
      cancelWhileBusy='Close'
      failure={failure}
      onConfirm={() => void run(() => revokeToken(id))}
      returnTo={returnTo}
    >
      <div className='border-t border-rule'>
        <PropertyRow label='Starts with' value={<span className='font-mono'>{prefix}…</span>} />
        <PropertyRow label='Created' value={formatMoment(createdAt)} />
        <PropertyRow
          label='Last used'
          value={lastUsedAt ? formatMoment(lastUsedAt) : 'Never used'}
        />
        <PropertyRow label='Expires' value={expiryOf(expiresAt)} />
      </div>
    </Dialog>
  );
}
