import type {ReactNode} from 'react';

import {WaitingPage} from '@/components/shared/waiting-message';
import {ChipPlace} from '@/features/banking/components/accounts-in-force';
import {isMessageAlone} from '@/features/banking/utils/page-state';
import {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';
import {useFocusOpener} from '@/hooks/use-opener';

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
  const state = useTrendsState(useCurrencyAnswer());
  const message = trendsMessage(state);
  if (!message) return children;
  return (
    <GateMessage title={title} hasChip={!isMessageAlone(state)}>
      {message}
    </GateMessage>
  );
}

function GateMessage({title, hasChip, children}: GateProps & {hasChip: boolean}) {
  useFocusOpener();
  return (
    <>
      {title}
      {hasChip && <ChipPlace />}
      <div className='mt-4'>{children}</div>
    </>
  );
}
