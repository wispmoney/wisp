import type {BankConnection} from '@wisp/contracts';

import {BandMessage} from './band-message';

/** A bank connected for the first time, still fetching: the page waits for it rather than showing empty figures. */
export function DataOnItsWay({page, connections}: {page: string; connections: BankConnection[]}) {
  const banks = [...new Set(connections.map(({aspspName}) => aspspName.trim()))];
  const named = banks.length === 1 ? `${banks[0]} is` : 'Your banks are';
  return (
    <BandMessage title='Your data is on its way'>
      {named} sending your transactions. {page} fills in as soon as they arrive, usually within a
      few minutes.
    </BandMessage>
  );
}
