import {isSameName, startsWithName} from '../banks/bank-names.ts';

const NAMES_BY_BANK = {
  ING: ['ING'],
  'Deutsche Bank': ['Deutsche Bank'],
  UniCredit: ['UniCredit', 'HypoVereinsbank'],
  'Crédit Agricole': ['Crédit Agricole'],
  KBC: ['KBC'],
  Nordea: ['Nordea'],
  Santander: ['Santander', 'Banco Santander'],
  Rabobank: ['Rabobank'],
  Raiffeisen: ['Raiffeisen', 'Raiffeisenbank', 'Raiffeisenlandesbank', 'Raiffeisenkasse'],
  bunq: ['bunq'],
};

export const homepageBanks = (removed: readonly string[]) =>
  Object.entries(NAMES_BY_BANK)
    .filter(
      ([, names]) =>
        !removed.some((gone) =>
          names.some((name) => isSameName(gone, name) || startsWithName(gone, name)),
        ),
    )
    .map(([bank]) => bank);
