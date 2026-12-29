const DAY = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const daysAfter = (date: string, days: number) =>
  new Date(at(date) + days * DAY).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) =>
  Array.from({length: Math.max(0, (at(to) - at(from)) / DAY + 1)}, (_, index) =>
    daysAfter(from, index),
  );

export const weekday = (date: string) => (new Date(at(date)).getUTCDay() + 6) % 7;
