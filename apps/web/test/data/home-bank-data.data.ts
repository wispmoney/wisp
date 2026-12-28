import type {
  BankTransactionCategory,
  TestBankDataRequest,
  TestBankTransactionInput,
} from '@wisp/contracts';

export const HOME_NOW = new Date('2026-11-05T12:00:00.000Z');

export const paid = (
  bookingDate: string,
  amount: string,
  counterpartyName: string,
  category: BankTransactionCategory,
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  counterpartyName,
  description: counterpartyName,
  category,
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});

export const IBAN = 'NL91ABNA0417164300';
export const withIban = (text: string) => `${text} ${IBAN}`;

export const withIbans = (data: TestBankDataRequest): TestBankDataRequest => ({
  ...data,
  accounts: data.accounts.map((account) => ({
    ...account,
    alias: withIban(account.alias ?? 'Example account'),
    transactions: account.transactions?.map((row) => ({
      ...row,
      description: withIban(row.description ?? 'Example payment'),
      counterpartyName: withIban(row.counterpartyName ?? 'Example payee'),
      bankTransactionDescription: withIban('Example transfer'),
      referenceNumber: withIban('Example reference'),
    })),
  })),
});

export const toCategorize = (bookingDate: string, amount: string, counterpartyName: string) => ({
  ...paid(bookingDate, amount, counterpartyName, 'NEEDS_REVIEW'),
});

export const monthsBetween = (from: string, to: string) => {
  const months: string[] = [];
  for (let date = new Date(`${from}-01T00:00:00Z`); date.toISOString().slice(0, 7) <= to;) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return months;
};

const day = (index: number, offset: number) =>
  String(((index * 7 + offset) % 27) + 1).padStart(2, '0');

function usualMonth(month: string, index: number): TestBankTransactionInput[] {
  const odd = index % 2 === 1;
  return [
    paid(`${month}-01`, '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
    paid(`${month}-03`, odd ? '-115.00' : '-85.00', 'Example Market', 'GROCERIES'),
    paid(`${month}-09`, odd ? '-90.00' : '-110.00', 'Example Grocer', 'GROCERIES'),
    paid(`${month}-15`, odd ? '-120.00' : '-80.00', 'Example Market', 'GROCERIES'),
    paid(`${month}-21`, odd ? '-95.00' : '-105.00', 'Example Grocer', 'GROCERIES'),
    paid(`${month}-27`, odd ? '-80.00' : '-120.00', 'Example Market', 'GROCERIES'),
    paid(`${month}-${day(index, 10)}`, odd ? '-230.00' : '-170.00', 'Example Store', 'SHOPPING'),
    paid(
      `${month}-${day(index, 5)}`,
      odd ? '-41.00' : '-19.00',
      'Example Transit',
      'TRANSPORTATION',
    ),
    paid(`${month}-${day(index, 16)}`, odd ? '-12.00' : '-18.00', 'Example Taxi', 'TRANSPORTATION'),
    paid(
      `${month}-${day(index, 20)}`,
      odd ? '-18.00' : '-42.00',
      'Example Cinema',
      'ENTERTAINMENT',
    ),
    paid(`${month}-${day(index, 2)}`, odd ? '-4.00' : '-16.00', 'Example Pharmacy', 'HEALTH'),
    paid(`${month}-25`, '3000.00', 'Example Employer', 'INCOME'),
  ];
}

export function homeBankData({
  november = [paid('2026-11-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES')],
  through = '2026-11-05',
}: {november?: TestBankTransactionInput[]; through?: string} = {}): TestBankDataRequest {
  const rows = [
    ...monthsBetween('2024-12', '2026-10').flatMap(usualMonth),
    paid('2025-06-20', '4000.00', 'Example Bonus', 'INCOME'),
    paid('2026-03-12', '-1500.00', 'Example Airline', 'TRAVEL'),
    toCategorize('2026-10-21', '-14.00', 'Example Kiosk'),
    toCategorize('2026-10-22', '-22.00', 'Example Bakery'),
    toCategorize('2026-10-24', '-9.50', 'Example Stall'),
    ...november,
  ];
  return {
    bankName: 'Example Bank',
    syncedAt: `${through}T11:00:00.000Z`,
    accounts: [
      {
        name: 'Example Account Holder',
        balance: '24300.00',
        transactionsFetchedThrough: through,
        transactions: rows.filter(({bookingDate}) => bookingDate! <= through),
      },
    ],
  };
}

const RECENT_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const MOBILE_LOGO =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAAyElEQVR42u3RQQ0AAAjEsDODMuRjAhnwaDIFa6pHh8UCAAAEAIAAABAAAAIAQAAACAAAAQAgAAAEAIAAABAAAAIAQAAACAAAAQAgAAAEAIAAABAAAAIAQAAACAAAAQAgAAAEAIAAABAAAAIAQAAACAAAAQAAwAUAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIwIcWcBbFZSync0QAAAAASUVORK5CYII=';

export const standingOutHome = () => {
  const data = homeBankData({
    november: [
      paid('2026-11-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
      paid('2026-11-02', '-480.00', 'Example Furniture', 'SHOPPING'),
      paid('2026-11-03', '-20.50', 'Example Gym', 'HEALTH'),
    ],
  });
  const mobile = (bookingDate: string, amount: string) => ({
    ...paid(bookingDate, amount, 'Example Mobile', 'SERVICES'),
    merchant: {brand: 'Example Mobile', logo: MOBILE_LOGO},
  });
  data.accounts[0].transactions!.push(
    ...RECENT_MONTHS.map((month) => mobile(`${month}-14`, '-12.50')),
    mobile('2026-10-14', '-15.00'),
    ...[...RECENT_MONTHS, '2026-10'].map((month) =>
      paid(`${month}-02`, '-35.00', 'Example Energy', 'HOUSING_AND_UTILITIES'),
    ),
    paid('2026-10-20', '-20.50', 'Example Gym', 'HEALTH'),
    paid('2026-10-27', '-20.50', 'Example Gym', 'HEALTH'),
  );
  return data;
};

export const FULL_MONTH_NOW = new Date('2026-11-26T12:00:00.000Z');

export const fullMonthHome = () => {
  const through = '2026-11-26';
  const data = standingOutHome();
  const [main] = data.accounts;
  main.transactionsFetchedThrough = through;
  main.transactions = [
    ...main.transactions!.filter(({category}) => category !== 'NEEDS_REVIEW'),
    ...usualMonth('2026-11', 23).filter(
      ({bookingDate}) => bookingDate! > '2026-11-03' && bookingDate! <= through,
    ),
    paid('2026-11-14', '-15.00', 'Example Mobile', 'SERVICES'),
    ...['10', '17', '24'].map((day) => paid(`2026-11-${day}`, '-20.50', 'Example Gym', 'HEALTH')),
  ];
  data.syncedAt = `${through}T11:00:00.000Z`;
  data.accounts.push(
    ...['Second', 'Third', 'Fourth', 'Fifth'].map((name) => ({
      name,
      balance: '100.00',
      transactionsFetchedThrough: through,
      transactions: [paid('2024-12-01', '1.00', 'Example Interest', 'INCOME')],
    })),
  );
  return data;
};

export const waitingToCategorize = (): TestBankDataRequest[] =>
  Array.from({length: 2}, (_, part) => ({
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        balance: '100.00',
        transactionsFetchedThrough: '2026-11-05',
        transactions: [
          paid('2024-12-01', '1.00', 'Example Interest', 'INCOME'),
          ...Array.from({length: 620}, (_, index) => ({
            amount: '-1.00',
            bookingDate: `2026-11-0${(index % 4) + 1}`,
            counterpartyName: `Example Shop ${part}-${index}`,
            categoryStatus: 'PENDING' as const,
            categoryWaitingUntil: '2026-12-03',
          })),
        ],
      },
    ],
  }));

export const USUAL_SPENDING: Partial<Record<BankTransactionCategory, number>> = {
  HOUSING_AND_UTILITIES: 1200,
  GROCERIES: 500,
  SHOPPING: 200,
  TRANSPORTATION: 60,
  ENTERTAINMENT: 30,
  HEALTH: 10,
};

const PAYEES: Partial<Record<BankTransactionCategory, [string, number]>> = {
  HOUSING_AND_UTILITIES: ['Example Landlord', 1],
  GROCERIES: ['Example Market', 9],
  TRANSPORTATION: ['Example Transit', 6],
  SHOPPING: ['Example Store', 12],
  TRAVEL: ['Example Airline', 12],
  ENTERTAINMENT: ['Example Cinema', 20],
  HEALTH: ['Example Pharmacy', 23],
};
const INCOME_DAYS: Record<string, number> = {'Example Bonus': 20};

export type CashFlowOptions = {
  firstMonth?: string;
  through?: string;
  spending?: (month: string) => Partial<Record<BankTransactionCategory, number>>;
  income?: (month: string) => Record<string, number>;
};

const cashFlowSpending = (month: string): Partial<Record<BankTransactionCategory, number>> => {
  if (month === '2026-11') return {HOUSING_AND_UTILITIES: 1200};
  return month === '2026-03' ? {...USUAL_SPENDING, TRAVEL: 1500} : {...USUAL_SPENDING};
};
const cashFlowIncome = (month: string): Record<string, number> => {
  if (month === '2026-11') return {};
  return month === '2025-06'
    ? {'Example Employer': 3000, 'Example Bonus': 4000}
    : {'Example Employer': 3000};
};

const money = (euros: number) => euros.toFixed(2);

export function cashFlowRows({
  firstMonth = '2024-12',
  through = '2026-11-05',
  spending = cashFlowSpending,
  income = cashFlowIncome,
}: CashFlowOptions = {}): TestBankTransactionInput[] {
  return monthsBetween(firstMonth, through.slice(0, 7))
    .flatMap((month) => [
      ...Object.entries(spending(month)).map(([category, amount]) => {
        const [payee, day] = PAYEES[category as BankTransactionCategory] ?? [
          `Example ${category.toLowerCase().replace(/_/g, ' ')}`,
          14,
        ];
        return paid(
          `${month}-${String(day).padStart(2, '0')}`,
          money(-amount),
          payee,
          category as BankTransactionCategory,
        );
      }),
      ...Object.entries(income(month)).map(([payer, amount]) =>
        paid(
          `${month}-${String(INCOME_DAYS[payer] ?? 25).padStart(2, '0')}`,
          money(amount),
          payer,
          'INCOME',
        ),
      ),
    ])
    .filter(({bookingDate}) => bookingDate! <= through);
}

export function startingOn(day: string, rows: TestBankTransactionInput[]) {
  return rows
    .filter(({bookingDate}) => bookingDate!.slice(0, 7) >= day.slice(0, 7))
    .map((row) => (row.bookingDate! < day ? {...row, bookingDate: day} : row));
}

export function cashFlowBankData(
  options: CashFlowOptions & {balance?: string; startsOn?: string} = {},
): TestBankDataRequest {
  const through = options.through ?? '2026-11-05';
  const rows = cashFlowRows(options);
  return {
    bankName: 'Example Bank',
    syncedAt: `${through}T11:00:00.000Z`,
    accounts: [
      {
        name: 'Example Account Holder',
        balance: options.balance ?? '24300.00',
        transactionsFetchedThrough: through,
        transactions: options.startsOn ? startingOn(options.startsOn, rows) : rows,
      },
    ],
  };
}

export const OCTOBER_NOW = new Date('2026-10-20T12:00:00.000Z');
const OCTOBER_SYNC = {syncedAt: '2026-10-14T09:00:00.000Z'};
const OCTOBER_THROUGH = '2026-10-14';

const HALF_YEAR = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const HALF_YEAR_GROCERIES = [
  ['-62.40', '-48.10', '-81.25'],
  ['-55.00', '-51.30', '-77.80'],
  ['-70.15', '-44.60', '-90.05'],
  ['-58.70', '-49.95', '-84.40'],
  ['-66.20', '-53.35', '-79.10'],
  ['-61.85', '-47.70', '-88.65'],
];

const halfYearRows = () => [
  paid('2026-03-28', '-35.00', 'Example Cafe', 'EATING_OUT'),
  ...HALF_YEAR.flatMap((month, index) => [
    paid(`${month}-01`, '-950.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
    paid(`${month}-05`, HALF_YEAR_GROCERIES[index][0], 'Example Market', 'GROCERIES'),
    paid(`${month}-08`, '-32.50', 'Example Cafe', 'EATING_OUT'),
    paid(`${month}-12`, HALF_YEAR_GROCERIES[index][1], 'Example Market', 'GROCERIES'),
    paid(`${month}-20`, HALF_YEAR_GROCERIES[index][2], 'Example Market', 'GROCERIES'),
    paid(`${month}-25`, '2600.00', 'Example Employer', 'INCOME'),
  ]),
];

export const lateSavingsHome = (): TestBankDataRequest[] => [
  {
    ...OCTOBER_SYNC,
    accounts: [
      {
        name: 'Alex Example',
        alias: 'Current account',
        balance: '2184.60',
        transactionsFetchedThrough: OCTOBER_THROUGH,
        transactions: [
          ...halfYearRows(),
          paid('2026-10-01', '-950.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
          paid('2026-10-04', '-41.20', 'Example Market', 'GROCERIES'),
          paid('2026-10-05', '-20.00', 'Example Bakery', 'GROCERIES'),
          paid('2026-10-08', '-28.90', 'Example Cafe', 'EATING_OUT'),
          paid('2026-10-09', '-400.00', 'Alex Example', 'TRANSFER_OUT'),
          {...paid('2026-10-10', '-30.00', 'Example Travel Shop', 'SHOPPING'), currency: 'CHF'},
          toCategorize('2026-10-11', '-64.00', 'Example Shop'),
          paid('2026-10-12', '15.00', 'Example Market', 'REFUND'),
          toCategorize('2026-10-13', '-19.99', 'Example Bookshop'),
        ],
      },
    ],
  },
  {
    statementFiles: true,
    accounts: [
      {
        name: 'Alex Example',
        alias: 'Savings',
        balance: '5400.00',
        transactionsFetchedThrough: '2026-10-02',
        importedAt: '2026-10-02T09:00:00.000Z',
        transactions: [
          paid('2026-03-03', '200.00', 'Example Interest', 'INCOME'),
          paid('2026-09-03', '200.00', 'Example Interest', 'INCOME'),
          paid('2026-10-02', '-15.00', 'Example Fees', 'SERVICES'),
        ],
      },
    ],
  },
];

export const oldAndNewAccountsHome = (): TestBankDataRequest[] => [
  {
    ...OCTOBER_SYNC,
    accounts: [
      {
        alias: 'Current account',
        balance: '1840.00',
        transactionsFetchedThrough: OCTOBER_THROUGH,
        transactions: [
          ...halfYearRows(),
          paid('2026-10-01', '-950.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
          paid('2026-10-05', '-58.40', 'Example Market', 'GROCERIES'),
        ],
      },
    ],
  },
  {
    ...OCTOBER_SYNC,
    accounts: [
      {
        alias: 'New account',
        balance: '300.00',
        transactionsFetchedThrough: OCTOBER_THROUGH,
        transactions: [paid('2026-10-06', '-12.00', 'Example Kiosk', 'EATING_OUT')],
      },
    ],
  },
  {
    statementFiles: true,
    accounts: [
      {
        alias: 'Old card',
        balance: '-25.00',
        transactionsFetchedThrough: '2026-08-31',
        importedAt: '2026-08-31T09:00:00.000Z',
        transactions: [
          paid('2026-03-01', '-10.00', 'Example Cinema', 'ENTERTAINMENT'),
          paid('2026-08-14', '-25.00', 'Example Cinema', 'ENTERTAINMENT'),
        ],
      },
    ],
  },
];

export const shortHistoryHome = (): TestBankDataRequest => ({
  ...OCTOBER_SYNC,
  accounts: [
    {
      balance: '640.00',
      transactionsFetchedThrough: OCTOBER_THROUGH,
      transactions: [
        paid('2026-10-01', '-22.50', 'Example Market', 'GROCERIES'),
        paid('2026-10-07', '-48.00', 'Example Pharmacy', 'HEALTH'),
      ],
    },
  ],
});

export const inLargeForints = ({accounts, ...bank}: TestBankDataRequest): TestBankDataRequest => {
  const forints = (amount: string | null | undefined) =>
    amount && (Number(amount) * 80_000).toFixed(2);
  return {
    ...bank,
    accounts: accounts.map((account) => ({
      ...account,
      currency: 'HUF',
      balance: forints(account.balance) ?? undefined,
      transactions: account.transactions?.map((row) => ({
        ...row,
        currency: 'HUF',
        amount: forints(row.amount)!,
      })),
    })),
  };
};
