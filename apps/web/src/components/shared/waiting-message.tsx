import {type ReactNode, createContext, use, useEffect, useState} from 'react';

import {BandMessage} from './band-message';

const Announce = createContext<(message: string | null) => void>(() => undefined);

export function WaitingPage({name, children}: {name: string; children: ReactNode}) {
  const [message, setMessage] = useState<string | null>();
  return (
    <Announce value={setMessage}>
      {children}
      <p role='status' className='sr-only'>
        {message === null ? `${name} has loaded` : message}
      </p>
    </Announce>
  );
}

export function WaitingMessage({title, children}: {title: string; children: ReactNode}) {
  const announce = use(Announce);
  useEffect(() => {
    announce(title);
    return () => announce(null);
  }, [announce, title]);
  return <BandMessage title={title}>{children}</BandMessage>;
}
