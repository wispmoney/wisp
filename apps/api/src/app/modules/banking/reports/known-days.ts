import type {DateRange} from '@wisp/contracts';

import {addDays, laterDate} from '@core/time/days';

import type {AccountStretch} from './balance-stretch.service';

export type BalanceHistory = {first: string; stretches: ReadonlyArray<Pick<AccountStretch, 'through' | 'amount'>>};

export function knownDays(accounts: readonly BalanceHistory[], last: string): DateRange | null {
	const [start] = accounts.map(({first}) => first).sort();
	if (!start) return null;
	const unknown = accounts.flatMap(unknownRuns);
	let [from, to] = [start, last];
	for (let run = runWith(unknown, from); run; run = runWith(unknown, from)) from = addDays(run.to, 1);
	for (let run = runWith(unknown, to); run; run = runWith(unknown, to)) to = addDays(run.from, -1);
	return from <= to ? {from, to} : null;
}

const runWith = (runs: readonly DateRange[], day: string) => runs.find(({from, to}) => from <= day && day <= to);

function unknownRuns({first, stretches}: BalanceHistory): DateRange[] {
	const sorted = [...stretches].sort((a, b) => a.through.localeCompare(b.through));
	return sorted.flatMap(({through, amount}, index) => {
		const from = index === 0 ? first : laterDate(first, addDays(sorted[index - 1].through, 1));
		return amount === null && from <= through ? [{from, to: through}] : [];
	});
}
