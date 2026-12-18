import type {BankTransaction} from '@wisp/contracts';

type TotalledRow = Pick<
  BankTransaction,
  | 'amount'
  | 'currency'
  | 'amountInBaseCurrency'
  | 'leftOutOfTotals'
  | 'bankAccountHidden'
  | 'cashFlowTreatment'
>;

export const countsInTotals = (row: TotalledRow) =>
  !row.leftOutOfTotals && !row.bankAccountHidden && row.cashFlowTreatment !== 'INTERNAL';

const sumAmountsInCents = (amounts: string[]) =>
  amounts.reduce((cents, amount) => cents + Math.round(Number(amount) * 100), 0) / 100;

export function pickedRowsTotal(
  picked: TotalledRow[],
  reportingCurrency: string | null | undefined,
): {amount: number; currency: string} | null {
  const rows = picked.filter(countsInTotals);
  if (rows.length === 0) return null;
  const [currency, ...otherCurrencies] = new Set(rows.map((row) => row.currency));
  if (otherCurrencies.length === 0)
    return {amount: sumAmountsInCents(rows.map((row) => row.amount)), currency};
  const baseAmounts = rows.map((row) => row.amountInBaseCurrency);
  if (!reportingCurrency || baseAmounts.some((amount) => amount === null)) return null;
  return {amount: sumAmountsInCents(baseAmounts as string[]), currency: reportingCurrency};
}
