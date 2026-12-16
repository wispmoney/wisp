import {addDays} from '../banking.utils';

/** A one-off is above this share of the owner's own purchases, so in their biggest 5%. */
export const ONE_OFF_PERCENTILE = 0.95;
/** With fewer purchases than this in the window, too few to say what is big for the owner, no bar applies. */
const MIN_PURCHASES_FOR_BAR = 60;

/** The 12 months up to and including `through`. */
export function oneOffWindowStart(through: string): string {
	const year = Number(through.slice(0, 4)) - 1;
	// 29 February has no day a year earlier; the 28th stands in for it.
	const monthDay = through.endsWith('-02-29') ? '-02-28' : through.slice(4);
	return addDays(`${year}${monthDay}`, 1);
}

/** The amount a one-off purchase is above, given the window's purchases: how many, and the one at the percentile. */
export function oneOffBar({count, atPercentile}: {count: number; atPercentile: string | null}): string {
	return atPercentile === null || count < MIN_PURCHASES_FOR_BAR ? '0' : atPercentile;
}
