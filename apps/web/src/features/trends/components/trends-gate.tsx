import type {ReactNode} from 'react';

import {WaitingPage} from '@/components/shared/waiting-message';
import {ChoiceInForce} from '@/features/banking/components/spending-notes';
import {isMessageAlone} from '@/features/banking/utils/page-state';
import {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';

import {useTrendsState} from '../hooks/use-trends-state';
import {ACCOUNTS_BUTTON} from '../utils/accounts-opener';
import {PART} from './report-frame';
import {trendsMessage} from './trends-message';

type GateProps = {title: ReactNode; chosen: string[] | undefined; children: ReactNode};

export function TrendsGate(props: GateProps) {
  return (
    <WaitingPage name='Trends'>
      <Gate {...props} />
    </WaitingPage>
  );
}

function Gate({title, chosen, children}: GateProps) {
  const state = useTrendsState(useCurrencyAnswer());
  const message = trendsMessage(state);
  if (!message) return children;
  return (
    <>
      {title}
      {!isMessageAlone(state) && (
        <ChoiceInForce part={PART} allFocus={ACCOUNTS_BUTTON} chosen={chosen} />
      )}
      <div className='mt-4'>{message}</div>
    </>
  );
}
