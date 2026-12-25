import {type ReactNode, use, useEffect, useLayoutEffect} from 'react';

import {BandMessage} from './band-message';
import {PageStatus, pageHeading, usePageStatus} from './page-status';

export function WaitingPage({name, children}: {name: string; children: ReactNode}) {
  const {text, actions} = usePageStatus(name);
  return (
    <PageStatus value={actions}>
      {children}
      <p role='status' className='sr-only'>
        {text}
      </p>
    </PageStatus>
  );
}

export function WaitingMessage({title, children}: {title: string; children: ReactNode}) {
  const {waits, waitingHeading} = use(PageStatus)!;
  useEffect(() => waits(title), [waits, title]);
  useLayoutEffect(() => {
    const heading = waitingHeading.current!;
    return () => {
      if (heading.matches(':focus'))
        requestAnimationFrame(() => pageHeading()?.focus({preventScroll: true}));
    };
  }, [waitingHeading]);
  return (
    <BandMessage title={title} headingRef={waitingHeading}>
      {children}
    </BandMessage>
  );
}
