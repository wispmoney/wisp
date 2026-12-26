import {type ReactNode, useState} from 'react';

export function KeptRoom({
  isFailed,
  scope,
  children,
}: {
  isFailed: boolean;
  scope: string;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState({scope, height: 0});
  const height = failed.scope === scope ? failed.height : 0;
  const keepHeight = (element: HTMLElement | null) => {
    if (element && isFailed && element.offsetHeight !== height)
      setFailed({scope, height: element.offsetHeight});
  };
  return (
    <div
      ref={keepHeight}
      style={isFailed || height === 0 ? undefined : {minHeight: height}}
      className='empty:hidden'
    >
      {children}
    </div>
  );
}
