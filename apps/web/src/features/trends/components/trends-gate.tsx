import type {ReactNode} from 'react';

import {WaitingPage} from '@/components/shared/waiting-message';

import {useTrendsState} from '../hooks/use-trends-state';
import {TrendsMessage} from './trends-message';

type GateProps = {title: ReactNode; children: ReactNode};

export function TrendsGate(props: GateProps) {
  return (
    <WaitingPage name='Trends'>
      <Gate {...props} />
    </WaitingPage>
  );
}

function Gate({title, children}: GateProps) {
  const state = useTrendsState();
  if (!state) return children;
  return (
    <>
      {title}
      <div className='mt-4'>
        <TrendsMessage state={state} />
      </div>
    </>
  );
}
