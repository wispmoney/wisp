const DAY_MS = 86_400_000;

export function addDays(date: string, days: number): string {
	const value = new Date(`${date}T00:00:00.000Z`);
	value.setUTCDate(value.getUTCDate() + days);
	return value.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function daysApart(left: string, right: string): number {
	return Math.abs(daysBetween(left, right));
}

export function earlierDate(left: string, right: string): string {
	return left < right ? left : right;
}

export function laterDate(left: string, right: string): string {
	return left > right ? left : right;
}
