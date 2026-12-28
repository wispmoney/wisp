import {ADD_DATA_REMINDER_DAYS, BANK_LIST, bankShortName} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

export const SETUP_TITLE = 'Your accounts in one place';
export const SKIP_SETUP = 'Skip for now';
export const READ_ONLY = "Wisp can only read your accounts. It can't move money.";
export const OTHER_WAYS = 'Other ways to add data';

const nameOf = (bankId: string) => {
  const bank = BANK_LIST.find(({id}) => id === bankId);
  return bank && bankShortName(bank);
};
const yourFile = (bankId: string) => {
  const name = nameOf(bankId);
  return name ? `your ${name} file` : 'your file';
};

export const addYourFile = (bankId: string) => `Add ${yourFile(bankId)}`;
export const continueWithFile = (bankId: string) => ({
  title: `Continue: add ${yourFile(bankId)}`,
  detail: `See how to get it from ${nameOf(bankId) ?? 'your bank'}`,
});

export const REMINDER = {
  ask: `Remind me in ${ADD_DATA_REMINDER_DAYS} days`,
  asked: (at: string) => `You get one email on ${format(parseISO(at), 'd MMMM')}.`,
  undo: 'Undo',
  askFailed: "Couldn't set the reminder. Try again.",
  undoFailed: "Couldn't undo the reminder. Try again.",
};
