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

export const toCategorize = (bookingDate: string, amount: string, counterpartyName: string) => ({
  ...paid(bookingDate, amount, counterpartyName, 'NEEDS_REVIEW'),
});

const monthsBetween = (from: string, to: string) => {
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

/**
 * Two years of an owner's everyday payments at one bank, synced on 5 November 2026 unless `through` names an earlier
 * last synced day: rent, groceries, shopping, transport, entertainment and health each month, a salary, a bonus in June
 * 2025 and a flight in March 2026, then only the rent in November. Three October payments wait for a category.
 */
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

/** Home's history plus a bill that went up, a new weekly bill and a one-off purchase in November. */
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

/** 1,240 rows past the AI allowance, waiting to be categorized from 3 Dec, in banks of a size one request takes. */
export const waitingToCategorize = (): TestBankDataRequest[] =>
  Array.from({length: 4}, (_, part) => ({
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        balance: '100.00',
        transactions: Array.from({length: 310}, (_, index) => ({
          amount: '-1.00',
          bookingDate: `2026-11-0${(index % 4) + 1}`,
          counterpartyName: `Example Shop ${part}-${index}`,
          categoryStatus: 'PENDING' as const,
          categoryWaitingUntil: '2026-12-03',
        })),
      },
    ],
  }));
