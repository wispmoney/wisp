import {BANK_LIST} from '@wisp/contracts';

import {bankShortName} from '@/features/banking/utils/listed-banks';

export const SUPPORTED_FILES = 'Which files can Wisp read?';
export const STANDARD_FORMATS = ['CAMT.053', 'MT940', 'OFX and QFX'] as const;

export function layoutBank(layout: string | null | undefined): string | null {
  if (!layout) return null;
  const banks = BANK_LIST.filter((bank) => bank.layouts.includes(layout));
  return banks.length === 1 ? bankShortName(banks[0]) : null;
}
