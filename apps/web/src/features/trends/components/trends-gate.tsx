import type {ReactNode} from 'react';

import {WaitingPage} from '@/components/shared/waiting-message';

import {useTrendsState} from '../hooks/use-trends-state';
import {trendsMessage} from './trends-message';

type GateProps = {title: ReactNode; children: ReactNode};

export function TrendsGate(props: GateProps) {
  return (
    <WaitingPage name='Trends'>
      <Gate {...props} />
    </WaitingPage>
  );
}

function Gate({title, children}: GateProps) {
  const message = trendsMessage(useTrendsState());
  if (!message) return children;
  return (
    <>
      {title}
      <div className='mt-4'>{message}</div>
    </>
  );
}
