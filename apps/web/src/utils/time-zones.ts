import {CURRENT_TIME_ZONE_NAMES} from '@wisp/contracts';

const OLD_TIME_ZONE_NAMES = new Map(
  [...CURRENT_TIME_ZONE_NAMES].map(([old, current]) => [current, old]),
);

export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export type TimeZoneOption = {
  value: string;
  label: string;
  offset: string;
  otherName?: string;
};

export function formatTimeZone(timeZone: string): string {
  return timeZone.replace(/_/g, ' ');
}

function offsetNow(timeZone: string, now: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(now);
    return parts.find(({type}) => type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

function resolvedTimeZone(timeZone: string): string | undefined {
  try {
    return new Intl.DateTimeFormat('en-US', {timeZone}).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

// IANA: a time zone can have several names, such as Asia/Calcutta and Asia/Kolkata, and browsers pick differently.
export function timeZoneOptions(current: string, now = new Date()): TimeZoneOption[] {
  // TypeScript: types Intl.supportedValuesOf only from the ES2022 lib.
  const {supportedValuesOf} = Intl as {supportedValuesOf?: (key: 'timeZone') => string[]};
  const currentZone = resolvedTimeZone(current);
  const names = new Set<string>(
    (supportedValuesOf ? supportedValuesOf('timeZone') : []).filter(
      (name) => resolvedTimeZone(name) !== currentZone,
    ),
  );
  names.add('UTC');
  names.add(current);
  return [...names]
    .sort((left, right) => left.localeCompare(right))
    .map((value) => ({
      value,
      label: formatTimeZone(value),
      offset: offsetNow(value, now),
      otherName: CURRENT_TIME_ZONE_NAMES.get(value) ?? OLD_TIME_ZONE_NAMES.get(value),
    }));
}

export function matchesTimeZone(option: TimeZoneOption, query: string): boolean {
  const haystack =
    `${option.label} ${option.value} ${option.otherName ?? ''} ${option.offset}`.toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export const dayIn = (timeZone: string | undefined, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone && resolvedTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
