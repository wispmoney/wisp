import type {ScopedMerchantGroupsResponse} from '@wisp/contracts';
import {useEffect} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {RowBones} from '@/components/core/row-bones';
import {LoadingRows} from '@/components/shared/list-section';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import type {Failure} from '@/hooks/use-held-failure';
import {useLeavePage} from '@/hooks/use-opener';
import {formatMoney, toCents} from '@/utils/money';

import type {CategorySearch} from '../types/trends-search';
import {rememberTrendsRows} from '../utils/remembered-rows';
import {BreakdownSection} from './report-frame';
import {BreakdownText, PART, ReportRows} from './report-rows';

const NAME = 'Top merchants';

export function CategoryMerchants({
  answer,
  failure,
  search,
  count,
  mayHaveUncounted,
}: {
  answer: ScopedMerchantGroupsResponse | undefined;
  failure: Failure | undefined;
  search: CategorySearch;
  count: number;
  mayHaveUncounted: boolean;
}) {
  const leave = useLeavePage();
  const merchants = answer?.merchants.filter(({spent}) => toCents(spent) > 0) ?? [];
  useEffect(() => {
    if (merchants.length > 0) rememberTrendsRows({categoryMerchants: merchants.length});
  }, [merchants.length]);
  const rows = () => {
    if (!answer && failure)
      return (
        <HoldRoom room={[<RowBones key='rows' still count={count} />]}>
          <FailedLoad showsCode title="Couldn't load merchants" failure={failure} />
        </HoldRoom>
      );
    if (!answer) return <LoadingRows label='Loading merchants' count={count} />;
    if (merchants.length === 0)
      return (
        <BreakdownText>No merchants {mayHaveUncounted && 'counted '}in this period.</BreakdownText>
      );
    return (
      <ReportRows
        items={merchants}
        rowOf={({id, name, count, spent, ...merchant}) => {
          const link = {to: '.', search: {...search, merchant: id}} as const;
          return {
            key: id,
            label: name,
            detail: countLabel(count, 'transaction'),
            amount: formatMoney(Number(spent), answer.baseCurrency),
            mark: <MerchantMark merchant={{name, ...merchant}} />,
            link,
            isOpen: search.merchant === id,
            onOpen: () =>
              leave(
                {part: PART, name: id},
                {...link, state: {merchantOpened: true}, resetScroll: false},
              ),
          };
        }}
      />
    );
  };
  return (
    <BreakdownSection name={NAME} scrollsAs={NAME}>
      {rows()}
    </BreakdownSection>
  );
}
