import {BANK_LIST, bankShortName} from '@wisp/contracts';

export const SUPPORTED_FILES = 'Which files can Wisp read?';
export const STANDARD_FORMATS = ['CAMT.053', 'MT940', 'OFX and QFX'] as const;

export function layoutBank(layout: string | null | undefined): string | null {
  if (!layout) return null;
  const [bank, ...others] = BANK_LIST.filter((bank) => bank.layouts.includes(layout));
  return bank && others.length === 0 ? bankShortName(bank) : null;
}
