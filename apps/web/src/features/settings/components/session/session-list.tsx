import type {Session} from '@wisp/contracts';
import {type MouseEvent, createElement, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Mark} from '@/components/core/mark';
import {PropertyGroup} from '@/components/core/property-row';
import {Row} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {RowList} from '@/components/core/row-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useKnownSize} from '@/hooks/use-known-size';

import {useGetSessions} from '../../api/use-get-sessions';
import {deviceState} from '../../utils/device-state';
import {formatMoment} from '../../utils/format-settings-date';
import {getSessionIcon} from '../../utils/get-session-icon';
import {type Leaving, LogOutDialog} from './log-out-dialog';

const inOrder = (sessions: readonly Session[]) =>
  [...sessions].sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) ||
      new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
  );

const DEVICE_WORDS = [
  {title: 'Chrome on Windows', detail: 'Example City · This device'},
  {title: 'Safari on iPhone', detail: 'Example City · Active 2 days ago'},
];

export function SessionList() {
  const read = useGetSessions();
  const {data: sessions} = read;
  const failure = useHeldFailure(read, {countsFailedRefresh: true});
  const size = useKnownSize('devices', sessions?.length) ?? 1;
  const list = useRef<HTMLUListElement>(null);
  const opener = useRef<{element: HTMLElement; nth: number}>(null);
  const [leaving, setLeaving] = useState<Leaving>();
  const [asks, setAsks] = useState(false);

  const devices = inOrder(sessions ?? []);
  const hasOthers = sessions ? devices.some(({isCurrent}) => !isCurrent) : size > 1;
  const ask = (event: MouseEvent<HTMLButtonElement>, next: Leaving, nth = 0) => {
    opener.current = {element: event.currentTarget, nth};
    setLeaving(next);
    setAsks(true);
  };
  const returnTo = () => {
    if (opener.current?.element.isConnected) return opener.current.element;
    const rows = [...(list.current?.querySelectorAll('button') ?? [])];
    return rows[Math.min(opener.current?.nth ?? 0, rows.length - 1)] ?? null;
  };

  const content = () => {
    if (!sessions && failure) return <FailedLoad title="Couldn't load devices" failure={failure} />;
    if (!sessions)
      return (
        <div role='status'>
          <span className='sr-only'>Loading devices</span>
          <RowBones look='wrapped' rows={DEVICE_WORDS} count={size} />
        </div>
      );
    return (
      <>
        <RowList ref={list}>
          {devices.map((session, index) => (
            <li key={session.id}>
              <DeviceRow session={session} onClick={(event) => ask(event, session, index)} />
            </li>
          ))}
        </RowList>
        {failure && <FailedLoad size='line' title="Couldn't refresh devices" failure={failure} />}
      </>
    );
  };
  return (
    <>
      <PropertyGroup
        pinned
        title='Logged-in devices'
        action={
          hasOthers && (
            <span className={sessions ? undefined : 'invisible'}>
              <Button variant='text' onClick={(event) => ask(event, 'others')}>
                Log out other devices
              </Button>
            </span>
          )
        }
      >
        {content()}
      </PropertyGroup>
      {leaving && (
        <LogOutDialog
          leaving={leaving}
          open={asks}
          onClose={() => setAsks(false)}
          returnTo={returnTo}
        />
      )}
    </>
  );
}

function DeviceRow({
  session,
  onClick,
}: {
  session: Session;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const {isCurrent, lastSeenAt, location, name} = session;
  const state = deviceState(session);
  return (
    <Row
      look='wrapped'
      leading={<Mark icon={createElement(getSessionIcon(session))} />}
      title={
        <>
          <span className='sr-only'>Log out </span>
          {name}
        </>
      }
      detail={
        <>
          {location && `${location} · `}
          <span title={isCurrent ? undefined : formatMoment(lastSeenAt)}>{state}</span>
        </>
      }
      onClick={onClick}
    />
  );
}
