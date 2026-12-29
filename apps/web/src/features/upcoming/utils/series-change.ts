import type {
  RecurringContinuationUpdate,
  RecurringSeries,
  RecurringSeriesCancelledUpdate,
  RecurringSeriesHiddenUpdate,
} from '@wisp/contracts';

import {withoutIbans} from '@/utils/account-numbers';

type Cancelled = {on: string; answered: string[]};

type Values = {hidden: boolean; linked: boolean; cancelled: Cancelled | null};
export type ChangeKind = keyof Values;

type ChangeOf<Kind extends ChangeKind> = {
  [K in Kind]: {kind: K; series: RecurringSeries; from: Values[K]; to: Values[K]};
}[Kind];
export type SeriesChange = ChangeOf<ChangeKind>;

type Definition<Kind extends ChangeKind> = {
  path: string;
  body: (to: Values[Kind]) => object;
  isOn: (value: Values[Kind]) => boolean;
  saved: (series: RecurringSeries, isOn: boolean) => string;
  failed: (series: RecurringSeries, isOn: boolean) => string;
};

const previousNameOf = ({continuation}: RecurringSeries) =>
  withoutIbans(continuation?.previousName ?? '');

const DEFINITIONS: {[K in ChangeKind]: Definition<K>} = {
  hidden: {
    path: 'hidden',
    body: (hidden) => ({hidden}) satisfies RecurringSeriesHiddenUpdate,
    isOn: (hidden) => hidden,
    saved: (_, isOn) => (isOn ? 'Hidden from recurring.' : 'Shown in recurring again.'),
    failed: (_, isOn) =>
      isOn ? "Couldn't hide it. Try again." : "Couldn't show it again. Try again.",
  },
  linked: {
    path: 'continuation',
    body: (linked) => ({linked}) satisfies RecurringContinuationUpdate,
    isOn: (linked) => linked,
    saved: (series, isOn) =>
      isOn
        ? `Counted with ${previousNameOf(series)} again.`
        : `Kept apart from ${previousNameOf(series)}.`,
    failed: (series, isOn) =>
      isOn
        ? `Couldn't count it with ${previousNameOf(series)}. Try again.`
        : `Couldn't keep it apart from ${previousNameOf(series)}. Try again.`,
  },
  cancelled: {
    path: 'cancelled',
    body: (cancelled) =>
      ({
        cancelledOn: cancelled?.on ?? null,
        answered: cancelled?.answered,
      }) satisfies RecurringSeriesCancelledUpdate,
    isOn: (cancelled) => cancelled !== null,
    saved: (series, isOn) =>
      `${withoutIbans(series.name)} is ${isOn ? '' : 'no longer '}marked as cancelled.`,
    failed: (_, isOn) =>
      isOn
        ? "Couldn't mark this as cancelled. Try again."
        : "Couldn't mark this as going on. Try again.",
  },
};

function defined<Kind extends ChangeKind>({kind, to}: ChangeOf<Kind>) {
  const {path, body, isOn} = DEFINITIONS[kind] as Definition<Kind>;
  return {path, body: body(to), isOn: isOn(to)};
}

export const isAskedOn = (change: SeriesChange) => defined(change).isOn;

export const requestOf = (change: SeriesChange, {key}: RecurringSeries) => {
  const {path, body} = defined(change);
  return {url: `/recurring-series/${key}/${path}`, body};
};

export const savedText = (change: SeriesChange) =>
  DEFINITIONS[change.kind].saved(change.series, isAskedOn(change));

export const failedText = (change: SeriesChange) =>
  DEFINITIONS[change.kind].failed(change.series, isAskedOn(change));

export const failedTexts = (kind: ChangeKind, series: RecurringSeries): [string, string] => [
  DEFINITIONS[kind].failed(series, true),
  DEFINITIONS[kind].failed(series, false),
];

export const inverseOf = (change: SeriesChange) =>
  ({...change, from: change.to, to: change.from}) as SeriesChange;

export const hide = (series: RecurringSeries, to: boolean): SeriesChange => ({
  kind: 'hidden',
  series,
  from: series.hidden,
  to,
});

export const link = (series: RecurringSeries, to: boolean): SeriesChange => ({
  kind: 'linked',
  series,
  from: !to,
  to,
});

const cancelledOf = ({cancellation}: RecurringSeries) =>
  cancellation && {on: cancellation.on, answered: cancellation.answered};

export const cancel = (series: RecurringSeries, today: string): SeriesChange => ({
  kind: 'cancelled',
  series,
  from: cancelledOf(series),
  to: {on: today, answered: []},
});

export const wasTheLast = (series: RecurringSeries): SeriesChange => {
  const {on, paidSince, answered} = series.cancellation!;
  return {
    kind: 'cancelled',
    series,
    from: cancelledOf(series),
    to: {on, answered: [...answered, ...paidSince.map(({id}) => id)]},
  };
};

export const goesOn = (series: RecurringSeries): SeriesChange => ({
  kind: 'cancelled',
  series,
  from: cancelledOf(series),
  to: null,
});
