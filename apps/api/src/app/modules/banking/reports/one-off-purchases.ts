import {addDays} from '../banking.utils';

export const ONE_OFF_PERCENTILE = 0.95;
const MIN_PURCHASES_FOR_BAR = 60;

export function oneOffWindowStart(through: string): string {
	const year = Number(through.slice(0, 4)) - 1;
	const monthDay = through.endsWith('-02-29') ? '-02-28' : through.slice(4);
	return addDays(`${year}${monthDay}`, 1);
}

export function oneOffBar({count, atPercentile}: {count: number; atPercentile: string | null}): string {
	return atPercentile === null || count < MIN_PURCHASES_FOR_BAR ? '0' : atPercentile;
}
