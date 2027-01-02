import {
  type BankTransactionsResponse,
  type ExampleAnswers,
  exampleReads,
  isTransactionsList,
  listedDaysOf,
} from '@wisp/contracts';
import {addDays, differenceInMilliseconds} from 'date-fns';

import {parseCalendarDate} from '@/utils/month';

const VisitorsDate = Date;
const visitorsFetch = fetch;
const LONGEST_WAIT_MS = 4000;
const LOGO_ADDRESS = /"(\/merchant-logos\/[^"]+)"/g;

const answersAt = async (address: string, signal?: AbortSignal) => {
  const response = await visitorsFetch(address, {signal});
  if (!response.ok) throw new Error(`The answers came back with ${response.status}.`);
  return (await response.json()) as ExampleAnswers;
};

const answersEveryRead = ({day, reads}: ExampleAnswers) =>
  exampleReads(day, listedDaysOf(reads)).every((read) => read in reads);

export async function newestAnswers(todays: string, built: string): Promise<ExampleAnswers> {
  const answers = await answersAt(todays, AbortSignal.timeout(LONGEST_WAIT_MS))
    .then((newest) => (answersEveryRead(newest) ? newest : null))
    .catch(() => null);
  return answers ?? answersAt(built);
}

export function setClockTo(day: string) {
  const dayStart = parseCalendarDate(day);
  const dayLength = differenceInMilliseconds(addDays(dayStart, 1), dayStart);
  const visitStart = new VisitorsDate().setHours(0, 0, 0, 0);
  const now = () => dayStart.getTime() + ((VisitorsDate.now() - visitStart) % dayLength);
  globalThis.Date = new Proxy(VisitorsDate, {
    construct: (target, given: [], newTarget) =>
      Reflect.construct(target, given.length ? given : [now()], newTarget) as Date,
    get: (target, name) => (name === 'now' ? now : (Reflect.get(target, name) as unknown)),
  });
}

const json = (body: string, status = 200) =>
  new Response(body, {status, headers: {'Content-Type': 'application/json'}});

// apps/api/docs/demo-accounts.md, "The public site's answers": a list ends after its prepared rows.
function endingAfterItsRows(read: string, answer: unknown) {
  if (!isTransactionsList(read)) return answer;
  const list = answer as BankTransactionsResponse;
  return {...list, total: list.transactions.length};
}

export function answerFrom({reads, logos}: ExampleAnswers) {
  const withLogos = (read: string) =>
    JSON.stringify(endingAfterItsRows(read, reads[read])).replace(
      LOGO_ADDRESS,
      (_, address: string) => JSON.stringify(logos[address] ?? null),
    );
  globalThis.fetch = (input, {method = 'GET'} = {}) => {
    const {pathname, search} = new URL(
      input instanceof Request ? input.url : input,
      'https://preview.invalid',
    );
    const read = pathname + search;
    if (method !== 'GET') {
      console.error(`The preview was asked to change something: ${method} ${read}`);
      return Promise.resolve(json('{}', 403));
    }
    if (read in reads) return Promise.resolve(json(withLogos(read)));
    return Promise.resolve(json('{}', 404));
  };
}
