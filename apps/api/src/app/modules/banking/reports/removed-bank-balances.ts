import {addDays} from '@core/time/days';

import {formatUnits, toUnits} from '../connections/file-account-balance';
import {
	type RemovedBankPeriod,
	type StoredBalance,
	periodWithCurrent,
	periodsWithPayments,
	settledPeriods,
} from '../sync/removed-bank-periods';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import {
	type BalanceStretch,
	type CurrentBalance,
	type DayBalance,
	NO_LAST_DAY,
	countBackOverCoveredDays,
	heldPending,
	joinCoveredDays,
	linkedDays,
	provenStatement,
	withDayBalance,
} from './balances-across-gaps';
import type {Payments} from './payments-between';

export type AccountHistory = {
	current: CurrentBalance | null;
	linked: readonly CoveredPeriod[];
	removed: readonly RemovedBankPeriod[];
	statements: readonly CoveredPeriod[];
};

export type OwnPeriod = {from: string; through: string; settled: StoredBalance | null};

type WithCurrent = AccountHistory & {current: CurrentBalance};

type Balance = StoredBalance & {day: string; arrived: string; isShown?: boolean};

type Part = {
	days: CoveredPeriod;
	by: 'linked bank' | 'removed bank' | 'statement';
	balance: Balance | 'current' | null;
};

type Stretch = {from: string; through: string; parts: Part[]};

const NOW = '9999';

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": one balance per connected stretch counts back, then balances of one day are laid over it.
export function accountStretches(history: AccountHistory, payments: Payments): BalanceStretch[] {
	const {linked, removed, statements} = history;
	const current = history.current ?? newestStoredBalance(history);
	if (!current) return [];
	if (removed.length === 0)
		return countBackOverCoveredDays(current, joinCoveredDays([...linked, ...statements]), payments);
	const checked = statements.map((days) => ({days, proven: provenStatement(days, payments)}));
	const proven = checked.flatMap((each) => each.proven ?? []);
	const stretches = connectedStretches({...history, current, statements: proven}, payments);
	const {alone, laidOver} = balancesOfOneDay({...history, current}, stretches);
	const unproven = stretches.reduce<readonly CoveredPeriod[]>(
		(left, stretch) => left.flatMap((part) => separatedFrom(stretch, part)),
		checked.flatMap(({days, proven}) => (proven ? [] : days)),
	);
	const blocks = joinCoveredDays([...stretches.flatMap(daysToCount), ...alone, ...unproven]);
	return laidOver.reduce(
		(counted, {amount, ...balance}) =>
			withDayBalance(counted, {...balance, units: toUnits(amount)}, current, payments),
		countBackOverCoveredDays(current, blocks, payments),
	);
}

export function balanceOn(history: AccountHistory, day: string, payments: Payments): Omit<DayBalance, 'day'> | null {
	const [stretch] = accountStretches(history, payments)
		.filter(({through}) => through >= day)
		.sort((one, other) => one.through.localeCompare(other.through));
	const {current} = history;
	const counted = stretch ?? (current && {through: current.day, units: current.units, holds: 'all'});
	if (!counted || counted.units === null) return null;
	const {holds} = counted;
	return {units: counted.units - payments.between(day, counted.through, holds), holds};
}

export function periodsOnceRemoved(
	history: AccountHistory,
	own: {periods: readonly OwnPeriod[]; ofCurrentDay: StoredBalance | null},
	removedAt: string,
	payments: Payments,
): RemovedBankPeriod[] {
	const {current, removed} = history;
	const isAlone = current !== null && current.day > (own.periods.at(-1)?.through ?? '');
	const periods = own.periods.map(({from, through, settled}, index): RemovedBankPeriod => {
		const holdsCurrent = current !== null && !isAlone && index === own.periods.length - 1;
		const period = {from, through, removedAt, holdsCurrent};
		const found = current && balanceOn(history, through, payments);
		if (!found) {
			const movesDaysBefore = balanceOn(history, addDays(from, -1), payments) !== null;
			return {...period, shown: null, settled: movesDaysBefore ? null : settled};
		}
		const shown = toStored(found);
		return {...period, shown, settled: settled ?? (current.day >= from ? shown : null)};
	});
	if (!isAlone) return [...settledPeriods(removed), ...periods];
	const shown = toStored({units: current.units, holds: 'all'});
	const alone = {from: null, through: current.day, shown, settled: own.ofCurrentDay ?? shown};
	return [...settledPeriods(removed), ...periods, {...alone, removedAt, holdsCurrent: true}];
}

function toStored({units, holds}: Omit<DayBalance, 'day'>): StoredBalance {
	return {amount: formatUnits(units), holds};
}

function newestStoredBalance(history: AccountHistory): CurrentBalance | null {
	const [newest] = history.removed.flatMap((period) => storedBalance(period, history) ?? []).sort(newestFirst);
	return newest ? {day: newest.day, units: toUnits(newest.amount), source: 'file'} : null;
}

function connectedStretches(history: WithCurrent, payments: Payments): Stretch[] {
	const {linked, removed, statements} = history;
	const kept = periodsWithPayments(removed).map((period): Part => {
		const isOpen = period.holdsCurrent && isShown(period, history);
		const days = {...linkedDays(period.from), ...(!isOpen && {through: period.through})};
		return {days, by: 'removed bank', balance: isOpen ? 'current' : storedBalance(period, history)};
	});
	const bankParts = new Map(
		[...linked.map(partOf('linked bank', payments)), ...kept].map((part) => [part.days, part]),
	);
	const stretches: Stretch[] = [];
	for (const {from, through, parts: covered} of joinCoveredDays([...bankParts.keys(), ...statements])) {
		const own = covered.map((days) => bankParts.get(days) ?? partOf('statement', payments)(days));
		const last = stretches.at(-1);
		const isConnected = last && from <= addDays(last.through, 1) && newestOf(last.parts)?.by !== 'statement';
		if (isConnected) Object.assign(last, {through, parts: [...last.parts, ...own]});
		else stretches.push({from, through, parts: own});
	}
	return stretches;
}

function partOf(by: Part['by'], payments: Payments) {
	return (days: CoveredPeriod): Part => {
		const {through, stated, importedAt = ''} = days;
		if (through === NO_LAST_DAY) return {days, by, balance: 'current'};
		const holds = heldPending(days, payments);
		return {days, by, balance: stated && {day: through, amount: stated.amount, holds, arrived: importedAt}};
	};
}

function eligibleParts({parts}: Stretch): Part[] {
	const shown = parts.find(({balance}) => detailsOf(balance)?.isShown);
	const shownSince = detailsOf(shown?.balance ?? null)?.arrived ?? '';
	return parts.filter(({by, balance}) => by !== 'statement' || (detailsOf(balance)?.arrived ?? '') >= shownSince);
}

function decidingBalance(stretch: Stretch): Balance | null {
	const eligible = eligibleParts(stretch);
	const exact = eligible.filter(({balance}) => {
		const details = detailsOf(balance);
		return !details || details.isShown || details.holds !== 'all';
	});
	return detailsOf((newestOf(exact) ?? newestOf(eligible))?.balance ?? null);
}

function detailsOf(balance: Part['balance']): Balance | null {
	return balance === 'current' ? null : balance;
}

function newestOf(parts: readonly Part[]): Part | null {
	const [newest = null] = parts
		.filter(({balance}) => balance)
		.sort((one, other) => newestFirst(one.balance!, other.balance!));
	return newest;
}

function isShown({removedAt}: RemovedBankPeriod, {current, removed}: AccountHistory): boolean {
	return current?.source === 'removed' && periodWithCurrent(removed)?.removedAt === removedAt;
}

function storedBalance(period: RemovedBankPeriod, history: AccountHistory): Balance | null {
	const {through, shown, settled, removedAt} = period;
	const showsIt = isShown(period, history);
	const balance = showsIt ? (shown ?? settled) : settled;
	return balance && {...balance, day: through, arrived: removedAt, isShown: showsIt};
}

function daysToCount(stretch: Stretch): CoveredPeriod[] {
	const {from, through, parts} = stretch;
	if (!holdsRemovedBank(stretch)) return parts.map(({days}) => days);
	const deciding = decidingBalance(stretch);
	const stated = deciding && decidesAlone(deciding);
	return [
		...parts.map(({days}) => ({...days, stated: null})),
		{from, through, firstPayment: null, opening: null, stated},
	];
}

function decidesAlone({day, amount, holds}: Balance): NonNullable<CoveredPeriod['stated']> {
	return {day, amount, holds, use: 'decides alone'};
}

function holdsRemovedBank({parts}: Stretch): boolean {
	return parts.some(({by}) => by === 'removed bank');
}

function balancesOfOneDay(history: WithCurrent, stretches: readonly Stretch[]) {
	const {current, linked, removed} = history;
	const {day: today, units, source} = current;
	const newest = {...toStored({units, holds: 'all'}), day: today, arrived: NOW};
	const stretchOf = (day: string) => stretches.find(({from, through}) => from <= day && day <= through);
	const isLinked = linked.some(({through}) => through === NO_LAST_DAY);
	const isObserved = source === 'file' ? stretchOf(today) : source === 'bank' && !isLinked;
	const stored = removed.filter(({from}) => from === null).flatMap((period) => storedBalance(period, history) ?? []);
	const balances = [...(isObserved ? [newest] : []), ...stored]
		.sort(newestFirst)
		.filter(({day}, index, all) => all.findIndex((other) => other.day === day) === index);
	const alone = balances
		.filter(({day}) => !stretchOf(day))
		.map((balance): CoveredPeriod => {
			const {day} = balance;
			return {from: day, through: day, firstPayment: null, opening: null, stated: decidesAlone(balance)};
		});
	const laidOver = balances.filter((balance) => {
		const stretch = stretchOf(balance.day);
		const newestInside = stretch && newestOf(eligibleParts(stretch))?.balance;
		const isTyped = source === 'stated' && balance.day >= today;
		return stretch && !isTyped && (!newestInside || newestFirst(balance, newestInside) < 0);
	});
	return {alone, laidOver};
}

function separatedFrom(stretch: Stretch, part: CoveredPeriod): CoveredPeriod[] {
	const {through} = stretch;
	const isInside = part.from <= through && through <= part.through;
	if (through === NO_LAST_DAY || !isInside || !holdsRemovedBank(stretch)) return [part];
	const nextDay = addDays(through, 1);
	const upToStretch = {...part, through, stated: null};
	if (part.through === through) return [upToStretch];
	return [upToStretch, {...part, from: nextDay, firstPayment: nextDay, opening: null}];
}

function newestFirst(one: Balance | 'current', other: Balance | 'current'): number {
	if (one === 'current' || other === 'current') return Number(other === 'current') - Number(one === 'current');
	return other.day.localeCompare(one.day) || other.arrived.localeCompare(one.arrived);
}
