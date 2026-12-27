import type {Session} from '@wisp/contracts';
import {type ReactNode, useEffect, useRef, useState} from 'react';

import {Dialog} from '@/components/core/dialog';
import {notice} from '@/components/core/notice';
import {PropertyRow} from '@/components/core/property-row';
import {useIsOnline} from '@/hooks/use-connection';
import {useLogOut} from '@/hooks/use-logout';
import {isReportedElsewhere} from '@/utils/api';
import {offlineReason} from '@/utils/offline-reason';
import {saveFailureText, saveFailureTexts} from '@/utils/save-failure';

import {useRevokeAllSessions} from '../../api/use-revoke-all-sessions';
import {useRevokeSession} from '../../api/use-revoke-session';
import {deviceState} from '../../utils/device-state';
import {formatMoment} from '../../utils/format-settings-date';

const OTHERS = 'others';
export type Leaving = Session | typeof OTHERS;

const DEVICE_FAILED = "Couldn't log out the device. Try again.";
const OTHERS_FAILED = "Couldn't log out the other devices. Try again.";

const keyOf = (leaving: Leaving) => (leaving === OTHERS ? OTHERS : leaving.id);

type Question = {
  title: string;
  detail: string;
  facts?: ReactNode;
  confirm: string;
  busy: boolean;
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

function useQuestion(leaving: Leaving): Question {
  const {revokeSession, isLoggingOut} = useRevokeSession();
  const {revokeAllSessions, isPending: areOthersLeaving} = useRevokeAllSessions();
  const {logOut, isPending: isThisLeaving} = useLogOut();
  if (leaving === OTHERS)
    return {
      title: 'Log out other devices',
      detail: 'Log out every device except this one? Access tokens keep working.',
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
    failed: DEVICE_FAILED,
    run: () => (isCurrent ? logOut() : revokeSession({id})),
  };
}

export function LogOutDialog({
  leaving,
  open,
  onClose,
  returnTo,
}: {
  leaving: Leaving;
  open: boolean;
  onClose: () => void;
  returnTo: () => HTMLElement | null;
}) {
  const online = useIsOnline();
  const {title, detail, facts, confirm, busy, failed, run} = useQuestion(leaving);
  const [failure, setFailure] = useState<{key: string; text: string}>();
  const key = keyOf(leaving);
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    shown.current = open ? key : undefined;
    return () => {
      shown.current = undefined;
    };
  }, [key, open]);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setFailure(undefined);
  }

  const leave = async () => {
    setFailure(undefined);
    try {
      await run();
      if (shown.current === key) onClose();
    } catch (error) {
      if (isReportedElsewhere(error)) return;
      if (shown.current === key) setFailure({key, text: saveFailureText(error, failed)});
      else notice.failure(failed);
    }
  };
  const [first, ...rest] = saveFailureTexts(failed);
  return (
    <Dialog
      negative
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      detail={detail}
      confirm={confirm}
      whyOff={!online && !busy ? offlineReason('log out') : undefined}
      busy={busy}
      busyLabel='Logging out…'
      cancelWhileBusy='Close'
      failure={{text: failure?.key === key ? failure.text : undefined, room: [first, ...rest]}}
      onConfirm={() => void leave()}
      returnTo={returnTo}
    >
      {facts}
    </Dialog>
  );
}
