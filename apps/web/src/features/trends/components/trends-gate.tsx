import type {ReactNode} from 'react';

import {WaitingPage} from '@/components/shared/waiting-message';
import {AccountsInForce, ChipPlace} from '@/features/banking/components/accounts-in-force';
import {isMessageAlone} from '@/features/banking/utils/page-state';
import {useCurrencyAnswer} from '@/features/reporting-currency/api/use-reporting-currency';
import {useFocusOpener} from '@/hooks/use-opener';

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
  if (isMessageAlone(state)) return <GateMessage title={title}>{message}</GateMessage>;
  return (
    <AccountsInForce part={PART} chosen={chosen} allFocus={ACCOUNTS_BUTTON}>
      {message ? (
        <GateMessage title={title} chip={<ChipPlace />}>
          {message}
        </GateMessage>
      ) : (
        children
      )}
    </AccountsInForce>
  );
}

function GateMessage({
  title,
  chip,
  children,
}: Record<'title' | 'children', ReactNode> & {chip?: ReactNode}) {
  useFocusOpener();
  return (
    <>
      {title}
      {chip}
      <div className='mt-4'>{children}</div>
    </>
  );
}
