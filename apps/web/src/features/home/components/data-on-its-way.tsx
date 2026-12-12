import type {BankConnection} from '@wisp/contracts';

import {BandMessage} from '@/components/shared/band-message';
import {SectionSkeleton} from '@/components/shared/page-section';

import {latestRows} from '../utils/section-counts';

/** A bank connected for the first time, still fetching: Home waits for it rather than showing empty figures. */
export function DataOnItsWay({connections}: {connections: BankConnection[]}) {
  const banks = [...new Set(connections.map(({aspspName}) => aspspName.trim()))];
  const named = banks.length === 1 ? `${banks[0]} is` : 'Your banks are';
  return (
    <>
      <BandMessage title='Your data is on its way'>
        {named} sending your transactions. Home fills in as soon as they arrive, usually within a
        few minutes.
      </BandMessage>
      <SectionSkeleton
        title='Latest transactions'
        count={latestRows({standsOut: 0, due: 1})}
        still
      />
    </>
  );
}
