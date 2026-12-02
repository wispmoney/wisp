import type {OperatorCounts, OperatorSourceCounts, OperatorStats} from '@wisp/contracts';

const WEEKS = ['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12'];

function counts(
  signUps: number[],
  activated: number[],
  rest: Omit<OperatorCounts, 'weeks' | 'signUps' | 'activated'>,
) {
  return {
    signUps: signUps.reduce((sum, count) => sum + count, 0),
    activated: activated.reduce((sum, count) => sum + count, 0),
    ...rest,
    weeks: WEEKS.map((week, index) => ({
      week,
      signUps: signUps[index],
      activated: activated[index],
    })),
  } satisfies OperatorCounts;
}

/** Three sources, one with a long referring host, as the stats page receives them. */
export function createOperatorStats(): OperatorStats {
  const sources: OperatorSourceCounts[] = [
    {
      source: 'newsletter',
      ...counts([12, 8, 5, 6, 4, 3], [6, 5, 3, 4, 2, 1], {
        backInWeekFour: 2,
        backInWeekFourBase: 11,
        returning: 4,
      }),
    },
    {
      source: 'a-very-long-referring-site-name.example',
      ...counts([4, 2, 1, 0, 3, 1], [2, 1, 0, 0, 2, 0], {
        backInWeekFour: 1,
        backInWeekFourBase: 3,
        returning: 1,
      }),
    },
    {
      source: 'direct',
      ...counts([2, 1, 0, 1, 0, 1], [1, 0, 0, 1, 0, 0], {
        backInWeekFour: 0,
        backInWeekFourBase: 1,
        returning: 0,
      }),
    },
  ];
  return {
    asOf: '2026-10-15',
    bars: {activated: 50, backInWeekFourShare: 0.1, returning: 10},
    total: counts([18, 11, 6, 7, 7, 5], [9, 6, 3, 5, 4, 1], {
      backInWeekFour: 3,
      backInWeekFourBase: 15,
      returning: 5,
    }),
    sources,
  };
}
