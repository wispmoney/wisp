import type {ExampleAnswers} from '@wisp/contracts';

import {answersEvery} from './reads';

const DAY_MS = 86_400_000;
const LONGEST_WAIT_MS = 4000;
const LOGO_ADDRESS = /"(\/merchant-logos\/[^"]+)"/g;

const isoDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');

const answersAt = async (address: string, signal?: AbortSignal) => {
  const response = await fetch(address, {signal});
  if (!response.ok) throw new Error(`The answers came back with ${response.status}.`);
  return (await response.json()) as ExampleAnswers;
};

export async function newestAnswers(
  todays: string,
  built: string,
  kindsNeeded: readonly string[],
): Promise<ExampleAnswers> {
  const answers = await answersAt(todays, AbortSignal.timeout(LONGEST_WAIT_MS))
    .then((newest) => (answersEvery(kindsNeeded, newest) ? newest : null))
    .catch(() => null);
  return answers ?? answersAt(built);
}

export function setClockTo(day: string) {
  const Real = Date;
  const offset = Math.round((Real.parse(day) - Real.parse(isoDay(new Real()))) / DAY_MS) * DAY_MS;
  if (offset === 0) return;
  const now = () => Real.now() + offset;
  globalThis.Date = new Proxy(Real, {
    construct: (target, given: [], newTarget) =>
      Reflect.construct(target, given.length ? given : [now()], newTarget) as Date,
    get: (target, name) => (name === 'now' ? now : (Reflect.get(target, name) as unknown)),
  });
}

const json = (body: string, status = 200) =>
  new Response(body, {status, headers: {'Content-Type': 'application/json'}});

export function answerFrom({reads, logos}: ExampleAnswers) {
  const withLogos = (read: string) =>
    JSON.stringify(reads[read]).replace(LOGO_ADDRESS, (_, address: string) =>
      JSON.stringify(logos[address] ?? null),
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
