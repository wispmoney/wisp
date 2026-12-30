import type {RecurringSeries} from '@wisp/contracts';

export function relinkedSeries(
  series: RecurringSeries,
  all: RecurringSeries[],
  known: ReadonlySet<string>,
) {
  const before = series.continuation;
  if (!before) return null;
  const matches = all.filter(
    (other) =>
      other.continuation?.linked === !before.linked &&
      other.continuation.previousName === before.previousName &&
      other.continuation.previousFirstDate === before.previousFirstDate &&
      other.continuation.previousLastDate === before.previousLastDate &&
      other.currency === series.currency &&
      other.direction === series.direction,
  );
  const fresh = matches.filter(({key}) => !known.has(key));
  return fresh.length === 1 ? fresh[0] : null;
}
