import type {BankConnection} from '@wisp/contracts';

import {WaitingMessage} from './waiting-message';

export function DataOnItsWay({page, connections}: {page: string; connections: BankConnection[]}) {
  const banks = [...new Set(connections.map(({aspspName}) => aspspName.trim()))];
  const named = banks.length === 1 ? `${banks[0]} is` : 'Your banks are';
  return (
    <WaitingMessage title='Your data is on its way'>
      {named} sending your transactions. {page} updates as soon as they arrive, usually within a few
      minutes.
    </WaitingMessage>
  );
}
