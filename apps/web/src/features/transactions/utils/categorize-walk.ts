import type {BankTransactionCategory} from '@wisp/contracts';

import type {CategorizeStep} from './categorize-steps';

type Answer = {category: BankTransactionCategory; ticked: string[]};

export type Walk = {
  steps: CategorizeStep[];
  at: number;
  answers: Record<string, Answer>;
  skipped: string[];
  filed: Record<string, BankTransactionCategory>;
  unconfirmed: string[];
};

export const startWalk = (steps: CategorizeStep[]): Walk => ({
  steps,
  at: 0,
  answers: {},
  skipped: [],
  filed: {},
  unconfirmed: [],
});

const isOpen = ({answers, skipped}: Walk, {id}: CategorizeStep) =>
  !answers[id] && !skipped.includes(id);

export const isDecided = (walk: Walk, step: CategorizeStep) => !isOpen(walk, step);

export const hasOpenSteps = (walk: Walk) => walk.steps.some((step) => isOpen(walk, step));

function moveOn(walk: Walk): Walk {
  const later = walk.steps.findIndex((step, index) => index > walk.at && isOpen(walk, step));
  if (later >= 0) return {...walk, at: later};
  const earlier = walk.steps.findIndex((step) => isOpen(walk, step));
  return {...walk, at: earlier >= 0 ? earlier : walk.steps.length};
}

const toNext = (walk: Walk): Walk => ({
  ...walk,
  at: hasOpenSteps(walk) ? walk.at + 1 : walk.steps.length,
});

export const settled = (walk: Walk, payments: string[]): Walk => ({
  ...walk,
  unconfirmed: walk.unconfirmed.filter((payment) => !payments.includes(payment)),
});

export const file = (walk: Walk, category: BankTransactionCategory, payments: string[]): Walk => ({
  ...settled(walk, payments),
  filed: {...walk.filed, ...Object.fromEntries(payments.map((payment) => [payment, category]))},
});

export const doubt = (walk: Walk, payments: string[]): Walk => ({
  ...walk,
  unconfirmed: [...new Set([...walk.unconfirmed, ...payments])],
});

export const notFiledIn = (walk: Walk, category: BankTransactionCategory, payments: string[]) =>
  payments.filter(
    (payment) => walk.filed[payment] !== category || walk.unconfirmed.includes(payment),
  );

export function answer(walk: Walk, category: BankTransactionCategory, ticked: string[]): Walk {
  const step = walk.steps[walk.at];
  if (!step) return walk;
  const {id} = step;
  const wasDecided = !isOpen(walk, step);
  const answered = {
    ...file(walk, category, ticked),
    answers: {...walk.answers, [id]: {category, ticked}},
    skipped: walk.skipped.filter((other) => other !== id),
  };
  return wasDecided ? toNext(answered) : moveOn(answered);
}

export function pass(walk: Walk): Walk {
  const step = walk.steps[walk.at];
  if (!step) return walk;
  if (!isOpen(walk, step)) return toNext(walk);
  return moveOn({...walk, skipped: [...walk.skipped, step.id]});
}

export const back = (walk: Walk): Walk => ({...walk, at: Math.max(0, walk.at - 1)});

export const add = (walk: Walk, steps: CategorizeStep[]): Walk =>
  steps.length === 0 ? walk : {...walk, steps: [...walk.steps, ...steps]};

const countOf = (steps: CategorizeStep[]) =>
  steps.reduce((count, {payments}) => count + payments.length, 0);

export const paymentsIn = (walk: Walk) => countOf(walk.steps);
export const paymentsLeft = (walk: Walk) =>
  countOf(walk.steps.filter((step) => isOpen(walk, step)));

export const paymentsSkipped = ({steps, filed, unconfirmed}: Walk) =>
  steps.flatMap(({payments}) => payments).filter(({id}) => !filed[id] && !unconfirmed.includes(id))
    .length;

export type Place = BankTransactionCategory | 'unconfirmed' | 'left';

const PLACES_LAST: Place[] = ['unconfirmed', 'left'];

export function whereItWent({answers, filed, unconfirmed}: Walk, {id, payments}: CategorizeStep) {
  const ids = new Set([...payments.map((payment) => payment.id), ...(answers[id]?.ticked ?? [])]);
  const counts = new Map<Place, number>();
  for (const payment of ids) {
    const place = unconfirmed.includes(payment) ? 'unconfirmed' : (filed[payment] ?? 'left');
    counts.set(place, (counts.get(place) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => PLACES_LAST.indexOf(a) - PLACES_LAST.indexOf(b));
}
