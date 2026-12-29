import {useEffect, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {LoadingRows} from '@/components/shared/list-section';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {sourceDrill} from '@/features/banking/utils/drill-links';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {ROWS_AT_ONCE, useGrownList} from '@/hooks/use-grown-list';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {type KeptRoom, useSettledRoom} from '@/hooks/use-kept-room';
import {realText, withoutIbans} from '@/utils/account-numbers';
import {formatMoney} from '@/utils/money';

import {useSources} from '../api/report-reads';
import {incomeSources, sourcesInterval} from '../utils/income-sources';
import {rememberTrendsRows, trendsRows} from '../utils/remembered-rows';
import {shareText, sharedTotal} from '../utils/spending-shares';
import {BreakdownPlace, BreakdownSection, type ReportFigures} from './report-frame';
import {BreakdownText, PART, ReportRows} from './report-rows';
import {UncountedNote} from './uncounted-note';

const NAME = 'From whom';

export function IncomeSources({
  figures,
  columns,
  room,
}: {
  figures: ReportFigures;
  columns: HTMLElement | null;
  room: KeptRoom;
}) {
  const {today, period, choice, round, isTogether, isPeriodKnown} = figures;
  const {data: answer, read} = useSources(today, choice, sourcesInterval(period));
  const data = isPeriodKnown ? answer : undefined;
  const failure = useHeldFailure(read, {scope: round, section: {missing: !data, reads: []}});
  const grown = useGrownList('sources', `${round}`);
  const [{sources: remembered}] = useState(trendsRows);
  const sources = data && incomeSources(data);
  const count = sources?.length ?? 0;
  useEffect(() => {
    if (count > 0) rememberTrendsRows({sources: count});
  }, [count]);

  const section = useRef<HTMLElement>(null);
  useSettledRoom(room, columns, {
    isSettled: !isTogether && Boolean(data ?? failure),
    answer: round,
    start: section,
  });

  const rows = () => {
    if (!data)
      return failure ? (
        <FailedLoad title="Couldn't load who paid you" failure={failure} />
      ) : (
        <LoadingRows label='Loading who paid you' count={Math.min(remembered, ROWS_AT_ONCE)} />
      );
    if (!sources) return <BreakdownText>No data for {period.name} yet.</BreakdownText>;
    if (count === 0) return <BreakdownText>No income in this period.</BreakdownText>;
    const total = sharedTotal(sources.map(({cents}) => cents));
    const through = data.scope.through ?? period.end;
    return (
      <ReportRows
        items={sources}
        grown={grown}
        rowOf={({source, cents}) => ({
          key: source.key,
          label: withoutIbans(source.label),
          amount: formatMoney(cents / 100, data.baseCurrency),
          share: shareText(cents / total),
          mark: (
            <MerchantMark
              merchant={{
                name: realText(source.label),
                logoUrl: source.merchantLogoUrl ?? null,
                mainCategory: source.category ?? null,
              }}
            />
          ),
          link: {
            to: '/transactions',
            search: {
              ...sourceDrill(source, period.start, through),
              ...chosenAccounts(data, choice.accounts),
            },
          },
        })}
      />
    );
  };
  return (
    <BreakdownPlace columns={columns} label={NAME} isTogether={isTogether} count={remembered}>
      <BreakdownSection
        ref={section}
        name={NAME}
        scrollsAs={`${NAME} ${round}`}
        note={(data ?? failure) && <UncountedNote endsList figures={figures} part={PART} />}
      >
        {rows()}
      </BreakdownSection>
    </BreakdownPlace>
  );
}
