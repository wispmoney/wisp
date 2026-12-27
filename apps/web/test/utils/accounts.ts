import type {BankBalanceTrend} from '@wisp/contracts';

export function balanceTrend(
  accounts: {id: string; start: number; step: number; rate?: number}[],
  months = 12,
): BankBalanceTrend {
  const today = new Date();
  const periods = Array.from({length: months}, (_, index) => {
    const end = new Date(today.getFullYear(), today.getMonth() - months + 2 + index, 0);
    const last = index === months - 1;
    const day = last ? today : end;
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return {
      start: `${date.slice(0, 7)}-01`,
      end: date,
      complete: !last,
      total: null,
      unknownBalances: 0,
      accounts: accounts.map(({id, start, step, rate = 1}) => ({
        id,
        balance: ((start + step * index) * rate).toFixed(2),
        ownBalance: (start + step * index).toFixed(2),
        unknown: false,
      })),
    };
  });
  return {baseCurrency: 'EUR', interval: 'month', periods};
}
