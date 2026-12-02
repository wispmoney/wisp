import type {
  OperatorAiSpend,
  OperatorBanks,
  OperatorControlSettings,
  OperatorCounts,
  OperatorSourceCounts,
  OperatorStats,
  OperatorWebVitals,
} from '@wisp/contracts';

const WEEKS = ['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12'];

function counts(signUps: number[], activated: number[], rest: Pick<OperatorCounts, 'returning'>) {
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
        returning: 4,
      }),
    },
    {
      source: 'a-very-long-referring-site-name.example',
      ...counts([4, 2, 1, 0, 3, 1], [2, 1, 0, 0, 2, 0], {
        returning: 1,
      }),
    },
    {
      source: 'direct',
      ...counts([2, 1, 0, 1, 0, 1], [1, 0, 0, 1, 0, 0], {
        returning: 0,
      }),
    },
  ];
  return {
    asOf: '2026-10-15',
    bars: {activated: 50, returning: 10},
    total: counts([18, 11, 6, 7, 7, 5], [9, 6, 3, 5, 4, 1], {
      returning: 5,
    }),
    sources,
  };
}

/** A credit period part-spent, with one call no list price covers. */
export function createOperatorAiSpend(): OperatorAiSpend {
  return {
    periodStart: '2026-10-15',
    periodEnd: '2026-11-14',
    creditUsd: 100,
    spentUsd: 23.4,
    unpricedCalls: 1,
    kinds: [
      {kind: 'CATEGORIZE', calls: 812, costUsd: 18.9},
      {kind: 'COLUMN_MAPPER', calls: 14, costUsd: 4.5},
      {kind: 'MERCHANT_IDENTIFICATION', calls: 1, costUsd: 0},
    ],
  };
}

/** One bank in each list, one of them with a long typed name. */
export function createOperatorBanks(): OperatorBanks {
  return {
    requests: [
      {
        bank: 'Example Cooperative Savings Bank of the Northern Provinces',
        countries: ['BE', 'NL'],
        requests: 3,
        accounts: 2,
      },
    ],
    layouts: [{bank: 'Example Bank', layouts: 2, accounts: 2}],
    misses: [{bankId: 'ing-nl', bank: 'ING', misses: 4, accounts: 3, lastOn: '2026-10-14'}],
  };
}

export function createOperatorWebVitals(): OperatorWebVitals {
  return {
    from: '2026-09-18',
    to: '2026-10-15',
    vitals: [
      {route: '/', metric: 'LCP', p75: 1840, samples: 120},
      {route: '/', metric: 'INP', p75: 96, samples: 88},
      {route: '/', metric: 'CLS', p75: 0.04, samples: 120},
      {route: '/', metric: 'TTFB', p75: 410, samples: 120},
      {route: '/accounts/$accountId', metric: 'LCP', p75: 2210, samples: 12},
    ],
  };
}

export function createOperatorSettings(
  overrides: Partial<OperatorControlSettings> = {},
): OperatorControlSettings {
  return {supportBanner: '', signUpDailyLimit: 100, ...overrides};
}
