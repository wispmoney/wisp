import {type Bank, type BankExportPlace, OTHER_BANK_EXPORT_STEPS} from '@wisp/contracts';

export type ExportWay = {place: BankExportPlace; steps: readonly string[]};

const OTHER_BANK: ExportWay = {place: 'website', steps: OTHER_BANK_EXPORT_STEPS};
const ON_COMPUTER = ['website', 'either', 'unstated', 'app'] as const;
const ON_PHONE = ['app', 'either', 'unstated', 'website'] as const;

export function exportWays(
  bank: Bank | null,
  onPhone: boolean,
): {first: ExportWay; other?: ExportWay} {
  if (!bank) return {first: OTHER_BANK};
  const [first, other] = (onPhone ? ON_PHONE : ON_COMPUTER).flatMap((place): ExportWay[] => {
    const steps = bank.exportSteps[place];
    return steps ? [{place, steps}] : [];
  });
  return {first, other};
}

export function isOnlyOnWebsite(bank: Bank | null) {
  const {first, other} = exportWays(bank, true);
  return bank !== null && first.place === 'website' && !other;
}

export const mayBeCsv = (file: string | undefined) => file === undefined || /\bCSV\b/.test(file);
