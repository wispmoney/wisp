import type {Session} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {Dialog} from '@/components/core/dialog';
import {PropertyRow} from '@/components/core/property-row';
import {useIsOnline} from '@/hooks/use-connection';
import {useLogOut} from '@/hooks/use-logout';
import {offlineReason} from '@/utils/offline-reason';

import {useRevokeAllSessions} from '../../api/use-revoke-all-sessions';
import {useRevokeSession} from '../../api/use-revoke-session';
import {deviceState} from '../../utils/device-state';
import {formatMoment} from '../../utils/format-settings-date';
import {useClosesWhileBusy} from '../use-closes-while-busy';

const OTHERS = 'others';
export type Leaving = Session | typeof OTHERS;

const DEVICE_FAILED = "Couldn't log out the device. Try again.";
const OTHERS_FAILED = "Couldn't log out the other devices. Try again.";

const keyOf = (leaving: Leaving) => (leaving === OTHERS ? OTHERS : leaving.id);

type Question = {
  title: string;
  detail: ReactNode;
  facts?: ReactNode;
  confirm: string;
  busy: boolean;
  worksOffline?: boolean;
  failed: string;
  run: () => Promise<unknown>;
};

const DeviceFacts = ({session}: {session: Session}) => (
  <div className='border-t border-rule'>
    {session.location && <PropertyRow label='Location' value={session.location} />}
    <PropertyRow
      label='IP address'
      value={<span className='wrap-anywhere tabular-nums'>{session.ip}</span>}
    />
    <PropertyRow label='Logged in' value={formatMoment(session.createdAt)} />
    {!session.isCurrent && (
      <PropertyRow label='Last active' value={formatMoment(session.lastSeenAt)} />
    )}
  </div>
);

function useQuestion(leaving: Leaving, tokensStay: boolean): Question {
  const {revokeSession, isLoggingOut} = useRevokeSession();
  const {revokeAllSessions, isPending: areOthersLeaving} = useRevokeAllSessions();
  const {logOut, isPending: isThisLeaving} = useLogOut();
  if (leaving === OTHERS)
    return {
      title: 'Log out other devices',
      detail: (
        <>
          Log out every device except this one?
          {tokensStay && <span className='block'>Access tokens keep working.</span>}
        </>
      ),
      confirm: 'Log out others',
      busy: areOthersLeaving,
      failed: OTHERS_FAILED,
      run: () => revokeAllSessions(),
    };
  const {id, isCurrent, name} = leaving;
  return {
    title: isCurrent ? 'Log out this device?' : `Log out ${name}?`,
    detail: deviceState(leaving),
    facts: <DeviceFacts session={leaving} />,
    confirm: 'Log out',
    busy: isCurrent ? isThisLeaving : isLoggingOut(id),
    worksOffline: isCurrent,
    failed: DEVICE_FAILED,
    run: () => (isCurrent ? logOut() : revokeSession({id})),
  };
}

export function LogOutDialog({
  leaving,
  tokensStay,
  open,
  onClose,
  returnTo,
}: {
  leaving: Leaving;
  tokensStay: boolean;
  open: boolean;
  onClose: () => void;
  returnTo: () => HTMLElement | null;
}) {
  const online = useIsOnline();
  const {
    title,
    detail,
    facts,
    confirm,
    busy,
    worksOffline = false,
    failed,
    run,
  } = useQuestion(leaving, tokensStay);
  const {
    failure,
    close,
    run: leave,
  } = useClosesWhileBusy({
    asked: keyOf(leaving),
    open,
    failed,
    onClose,
  });
  return (
    <Dialog
      negative
      open={open}
      onOpenChange={(next) => !next && close()}
      title={title}
      detail={detail}
      confirm={confirm}
      whyOff={!online && !worksOffline ? offlineReason('log out') : undefined}
      busy={busy}
      busyLabel='Logging out…'
      cancelWhileBusy='Close'
      failure={failure}
      onConfirm={() => void leave(run)}
      returnTo={returnTo}
    >
      {facts}
    </Dialog>
  );
}
