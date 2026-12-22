import type {DateRange} from '@wisp/contracts';

import {addDays} from '../banking.utils';

export function withoutGaps(ranges: readonly DateRange[], gaps: readonly DateRange[]): DateRange[] {
	let left = [...ranges];
	for (const gap of gaps) {
		if (gap.from > gap.to) continue;
		left = left.flatMap((range) => {
			if (gap.to < range.from || gap.from > range.to) return [range];
			const parts: DateRange[] = [];
			if (gap.from > range.from) parts.push({from: range.from, to: addDays(gap.from, -1)});
			if (gap.to < range.to) parts.push({from: addDays(gap.to, 1), to: range.to});
			return parts;
		});
	}
	return left;
}

export function mergeRanges(ranges: readonly DateRange[], lastDay: string): DateRange[] {
	const merged: DateRange[] = [];
	for (const range of [...ranges].sort((a, b) => a.from.localeCompare(b.from))) {
		if (range.from > lastDay) continue;
		const to = range.to < lastDay ? range.to : lastDay;
		const last = merged.at(-1);
		if (last && range.from <= addDays(last.to, 1)) {
			if (to > last.to) last.to = to;
		} else merged.push({from: range.from, to});
	}
	return merged;
}
