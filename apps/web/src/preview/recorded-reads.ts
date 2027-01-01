import {type BankTransactionsResponse, type ExampleAnswers} from '@wisp/contracts';
import {
  addMonths,
  differenceInCalendarMonths,
  endOfMonth,
  isLastDayOfMonth,
  startOfMonth,
  startOfYear,
  subMonths,
  subYears,
} from 'date-fns';
import {createRoot} from 'react-dom/client';

import {NAV_ITEMS} from '@/components/shell/nav-items';
import {localDate, parseCalendarDate} from '@/utils/month';

import {answerFrom, setClockTo} from './prepared-answers';
import {startPreview} from './preview-app';

const OPENED_ON = '2027-05-17';
const LISTED = {newestListed: '2027-04-23', oldestListed: '2027-04-09'};
const QUIET_MS = 1000;
const DAY = /\d{4}-\d{2}-\d{2}/g;

const kindOf = (read: string) => read.replace(DAY, 'day');
const times = <Item>(count: number, item: (index: number) => Item) =>
  Array.from({length: count}, (_, index) => item(index));

function movedToOpening({day, reads}: ExampleAnswers): ExampleAnswers['reads'] {
  const months = differenceInCalendarMonths(parseCalendarDate(OPENED_ON), parseCalendarDate(day));
  const moved = (date: string) => {
    if (date === day) return OPENED_ON;
    const then = addMonths(parseCalendarDate(date), months);
    return localDate(isLastDayOfMonth(parseCalendarDate(date)) ? endOfMonth(then) : then);
  };
  return JSON.parse(JSON.stringify(reads).replace(DAY, moved)) as ExampleAnswers['reads'];
}

function listedOnItsOwnDays(list: BankTransactionsResponse): BankTransactionsResponse {
  const transactions = list.transactions.map((transaction, index) => ({
    ...transaction,
    date: index ? LISTED.oldestListed : LISTED.newestListed,
  }));
  return {...list, transactions};
}

function nameOfDay(asked: string) {
  const opened = parseCalendarDate(OPENED_ON);
  const names: Record<string, string> = {
    [OPENED_ON]: 'day',
    [localDate(endOfMonth(opened))]: 'monthEnd',
    [localDate(startOfMonth(opened))]: 'monthStart',
    [LISTED.newestListed]: 'newestListed',
    [LISTED.oldestListed]: 'oldestListed',
  };
  for (const earlier of times(11, (index) => index + 1))
    names[localDate(startOfMonth(subMonths(opened, earlier)))] = `monthStart-${earlier}`;
  for (const earlier of times(30, (index) => index + 1))
    names[localDate(startOfYear(subYears(opened, earlier)))] = `yearStart-${earlier}`;
  const name = names[asked];
  if (!name) throw new Error(`A screen asks for ${asked}, which no name in the reads stands for.`);
  return `{${name}}`;
}

export async function recordReads(answers: ExampleAnswers) {
  const answered = new Map(
    Object.entries(movedToOpening(answers)).map(([read, answer]) => [
      kindOf(read),
      read.includes('sort') ? listedOnItsOwnDays(answer as BankTransactionsResponse) : answer,
    ]),
  );
  setClockTo(OPENED_ON);
  const asked = new Set<string>();
  let lastAsked: number;
  const reads = new Proxy<ExampleAnswers['reads']>(
    {},
    {
      has: (_, read: string) => {
        asked.add(read);
        lastAsked = performance.now();
        return answered.has(kindOf(read));
      },
      get: (_, read: string) => answered.get(kindOf(read)),
    },
  );
  answerFrom({...answers, reads});

  for (const {to} of NAV_ITEMS) {
    const root = createRoot(document.getElementById('live')!);
    root.render(await startPreview(to));
    lastAsked = performance.now();
    while (performance.now() - lastAsked < QUIET_MS)
      await new Promise((resolve) => setTimeout(resolve, QUIET_MS / 4));
    root.unmount();
  }
  return {
    asked: [...asked].map((read) => read.replace(DAY, nameOfDay)),
    unanswered: [...asked].filter((read) => !answered.has(kindOf(read))),
  };
}
