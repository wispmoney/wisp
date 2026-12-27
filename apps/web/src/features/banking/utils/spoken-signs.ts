import type {BankTransaction} from '@wisp/contracts';

import {isPendingBankTransaction} from './formatters';

export type Signed = Pick<BankTransaction, 'note' | 'tags' | 'recurring' | 'transactionStatus'>;

export const PENDING_SIGN = 'Pending';
export const RECURRING_SIGN = 'Recurring payment';
const SPOKEN_NOTE_LENGTH = 100;

export const hasSigns = ({note, tags, recurring}: Signed) =>
  Boolean(note) || tags.length > 0 || recurring;

function spokenNote(note: string) {
  const text = note.replace(/\s+/g, ' ').trim();
  if (text.length <= SPOKEN_NOTE_LENGTH) return text;
  const start = text.slice(0, SPOKEN_NOTE_LENGTH + 1);
  const lastSpace = start.lastIndexOf(' ');
  return `${start.slice(0, lastSpace > 0 ? lastSpace : SPOKEN_NOTE_LENGTH)}…`;
}

export function spokenSigns(transaction: Signed) {
  const {note, tags, recurring} = transaction;
  return [
    isPendingBankTransaction(transaction) && PENDING_SIGN.toLowerCase(),
    recurring && RECURRING_SIGN.toLowerCase(),
    note && `note: ${spokenNote(note)}`,
    tags.length > 0 && `tagged ${tags.map(({name}) => name).join(', ')}`,
  ]
    .filter(Boolean)
    .map((sign) => `, ${sign}`)
    .join('');
}
