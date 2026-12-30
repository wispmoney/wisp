import {BANK_LIST, type Bank, bankShortName} from '@wisp/contracts';

export const SUPPORTED_FILES = 'Which files can Wisp read?';
export const STANDARD_FORMATS = ['CAMT.053', 'MT940', 'OFX and QFX'] as const;

export function bankOfLayout(layout: string | null | undefined): Bank | null {
  if (!layout) return null;
  const [bank, ...others] = BANK_LIST.filter(({layouts}) => layouts.includes(layout));
  return bank && others.length === 0 ? bank : null;
}

export function layoutBank(layout: string | null | undefined): string | null {
  const bank = bankOfLayout(layout);
  return bank && bankShortName(bank);
}
