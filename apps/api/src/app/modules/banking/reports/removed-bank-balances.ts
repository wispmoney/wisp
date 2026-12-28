import {addDays, earlierDate} from '@core/time/days';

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
	settled?: Balance | null;
};

type Stretch = {from: string; through: string; parts: Part[]};

type Segment = {from: string; through: string; balance: Balance | null; unknownThrough: string | null};

type StatedPart = Omit<Part, 'balance'> & {balance: Balance};

type Certain = {day: string; units: bigint};

const NOW = '9999';

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": the nearest certain balance after a day counts back to it, then balances of one day are laid over it.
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
	const certain = stretches
		.flatMap(({parts}) => parts.map((part) => ({...part, balance: part.settled ?? part.balance})))
		.filter(isStated)
		.filter(({balance}) => balance.kind === 'booked');
	const kept = stretches.filter(holdsRemovedBank);
	const segments: Segment[] = [];
	for (const stretch of kept) {
		const later = stretches.find(({from}) => from === addDays(stretch.through, 1));
		const known = later ? openingOf(later, current, payments) : null;
		segments.push(...segmentsOf(stretch, known, certain, payments));
	}
	const unproven = kept.reduce<readonly CoveredPeriod[]>(
		(left, stretch) => left.flatMap((part) => outside(stretch, segments, part)),
		checked.flatMap(({days, proven}) => (proven ? [] : days)),
	);
	const openings = kept.flatMap((stretch) => openingsAfterGap(stretch, segments, stretches));
	const covered = stretches.flatMap((stretch) =>
		holdsRemovedBank(stretch) ? [] : stretch.parts.map(({days}) => days),
	);
	const blocks = joinCoveredDays([...segments.map(daysToCount), ...openings, ...covered, ...alone, ...unproven]);
	const unknown = segments.flatMap(({unknownThrough, through}): BalanceStretch[] =>
		unknownThrough === null ? [] : [{through: earlierDate(unknownThrough, through), units: null, holds: []}],
	);
	const counted = countBackOverCoveredDays(current, blocks, payments).filter(
		({through}) => !unknown.some((each) => each.through === through),
	);
	return laidOver.reduce(
		(among, {amount, ...balance}) => withDayBalance(among, {...balance, units: toUnits(amount)}, current, payments),
		[...counted, ...unknown],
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
		return {
			...period,
			shown,
			settled: settled ?? (current.day >= from ? withoutPending(shown, period, payments) : null),
		};
	});
	if (!isAlone) return [...settledPeriods(removed), ...periods];
	const shown = toStored({units: current.units, holds: 'all'});
	const alone = {from: null, through: current.day, shown, settled: own.ofCurrentDay ?? shown};
	return [...settledPeriods(removed), ...periods, {...alone, removedAt, holdsCurrent: true}];
}

function toStored({units, holds}: Omit<DayBalance, 'day'>): StoredBalance {
	return {amount: formatUnits(units), holds, kind: holds === 'all' ? 'available' : 'booked'};
}

export function withoutPending(
	balance: StoredBalance,
	period: {from: string; through: string},
	payments: Payments,
): StoredBalance {
	if (balance.holds !== 'all') return balance;
	return {...balance, amount: formatUnits(toUnits(balance.amount) - payments.pendingIn(period)), holds: []};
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
		if (isOpen) return {days, by: 'removed bank', balance: 'current'};
		return {days, by: 'removed bank', balance: storedBalance(period, history), settled: settledBalance(period)};
	});
	const bankParts = new Map(
		[...linked.map(partOf('linked bank', payments)), ...kept].map((part) => [part.days, part]),
	);
	const stretches: Stretch[] = [];
	for (const {from, through, parts: covered} of joinCoveredDays([...bankParts.keys(), ...statements])) {
		const parts = covered.map((days) => bankParts.get(days) ?? partOf('statement', payments)(days));
		const last = stretches.at(-1);
		if (last && from <= last.through) Object.assign(last, {through, parts: [...last.parts, ...parts]});
		else stretches.push({from, through, parts});
	}
	return stretches;
}

function partOf(by: Part['by'], payments: Payments) {
	return (days: CoveredPeriod): Part => {
		const {through, stated, importedAt = ''} = days;
		if (through === NO_LAST_DAY) return {days, by, balance: 'current'};
		const holds = heldPending(days, payments);
		const kind = by === 'linked bank' && holds === 'all' ? 'available' : 'booked';
		return {
			days,
			by,
			balance: stated && {day: through, amount: stated.amount, holds, kind, arrived: importedAt},
		};
	};
}

function eligibleParts({parts}: Stretch): Part[] {
	const shown = parts.find(({balance}) => detailsOf(balance)?.isShown);
	const shownSince = detailsOf(shown?.balance ?? null)?.arrived ?? '';
	return parts.filter(({by, balance}) => by !== 'statement' || (detailsOf(balance)?.arrived ?? '') >= shownSince);
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": each day counts back from the nearest balance after it that is certain.
function segmentsOf(
	stretch: Stretch,
	known: Certain | null,
	certain: readonly StatedPart[],
	payments: Payments,
): Segment[] {
	const {from, through, parts} = stretch;
	const isCurrent = parts.some(({balance}) => balance === 'current');
	const stated = isCurrent ? [] : statedParts(eligibleParts(stretch));
	const segments: Segment[] = [];
	let end = through;
	let before = known;
	while (end >= from) {
		const [next] = stated
			.filter(({days}) => days.from <= end)
			.sort((one, other) => newestFirst(one.balance, other.balance));
		if (!next) break;
		const settled = segments.length > 0 && next.settled ? {...next, balance: next.settled} : next;
		const {balance, unknownThrough} = certainBalance(settled, certain, payments);
		const cut = cutTo(end, {...next, balance}, before, payments);
		before = balanceBefore(next, cut, payments);
		segments.push({from: addDays(before.day, 1), through: end, balance: cut, unknownThrough});
		end = before.day;
	}
	const last = segments.at(-1);
	if (!last) return [{from, through, balance: null, unknownThrough: null}];
	last.from = from;
	return segments;
}

function openingsAfterGap(
	{from, parts}: Stretch,
	segments: readonly Segment[],
	stretches: readonly Stretch[],
): CoveredPeriod[] {
	if (stretches.some(({through}) => through === addDays(from, -1))) return [];
	const {through} = firstSegment(segments, from);
	return parts
		.filter(({by, days}) => by === 'statement' && days.from === from)
		.map(({days}) => ({...days, through, stated: null}));
}

function firstSegment(segments: readonly Segment[], from: string): Segment {
	return segments.find((segment) => segment.from === from)!;
}

function statedParts(parts: readonly Part[]): StatedPart[] {
	const stated = parts.filter(isStated);
	return stated.map((part) => {
		if (part.by === 'statement') return part;
		const sameDay = stated.filter(({by, balance}) => by !== 'statement' && balance.day === part.balance.day);
		const [newest] = sameDay.sort((one, other) => newestFirst(one.balance, other.balance));
		return {...part, balance: newest.balance};
	});
}

function isStated(part: Part): part is StatedPart {
	return detailsOf(part.balance) !== null;
}

function isCertain({balance}: StatedPart): boolean {
	return balance.isShown === true || balance.kind === 'booked';
}

function cutTo(end: string, {by, days, balance}: StatedPart, known: Certain | null, payments: Payments): Balance {
	const {amount, holds, arrived} = balance;
	const day = earlierDate(end, balance.day);
	const heldAll = toUnits(amount) - payments.between(day, balance.day, holds);
	const heldSent = toUnits(amount) - payments.sentBetween(day, balance.day, holds, arrived);
	const late = day === days.through ? payments.lateOn(day, arrived) : 0n;
	const isAll = by === 'statement' || (known?.day === day && known.units === heldAll);
	const units = isAll ? heldAll : heldSent + late;
	return {...balance, day, amount: formatUnits(units)};
}

function openingOf(stretch: Stretch, current: CurrentBalance, payments: Payments): Certain | null {
	const {from, parts} = stretch;
	const day = addDays(from, -1);
	if (parts.some(({balance}) => balance === 'current'))
		return {day, units: current.units - payments.between(day, current.day, 'all')};
	const [first] = parts
		.filter(isStated)
		.filter(({days, balance}) => days.from === from && balance.kind === 'booked')
		.sort((one, other) => Number(other.by === 'statement') - Number(one.by === 'statement'));
	return first ? balanceBefore(first, first.balance, payments) : null;
}

function balanceBefore({by, days}: StatedPart, {day, amount, holds}: Balance, payments: Payments): Certain {
	const dayBefore = addDays(days.from, -1);
	if (by === 'statement') {
		const paidFirst = days.firstPayment === days.from ? 0n : payments.bookedBetween(dayBefore, days.from);
		return {day: dayBefore, units: toUnits(days.opening!) - paidFirst};
	}
	return {day: dayBefore, units: toUnits(amount) - payments.between(dayBefore, day, holds)};
}

function certainBalance(
	part: StatedPart,
	certain: readonly StatedPart[],
	payments: Payments,
): {balance: Balance; unknownThrough: string | null} {
	const {days, balance} = part;
	if (isCertain(part)) return {balance, unknownThrough: null};
	const {day, amount, holds, arrived} = balance;
	const compared = certain
		.flatMap((other) => [balanceBefore(other, other.balance, payments), closing(other.balance)])
		.filter((known) => known.day >= addDays(days.from, -1) && known.day <= day)
		.sort((one, other) => other.day.localeCompare(one.day))
		.map((known) => {
			const {listed, unlisted, lastUnlisted} = payments.unsentIn({from: days.from, through: known.day}, arrived);
			const counted = toUnits(amount) - payments.sentBetween(known.day, day, holds, arrived);
			return {extra: counted + listed - known.units, unlisted, lastUnlisted};
		});
	if (compared.length === 0 || compared.some(({extra, unlisted}) => extra === 0n || extra === -unlisted))
		return {balance, unknownThrough: null};
	const {extra, lastUnlisted} = compared.find((each) => each.lastUnlisted === null) ?? compared.at(-1)!;
	return {
		balance: {...balance, amount: formatUnits(toUnits(amount) - extra)},
		unknownThrough: lastUnlisted && addDays(lastUnlisted, -1),
	};
}

function closing({day, amount}: Balance): Certain {
	return {day, units: toUnits(amount)};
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
	const {through, shown, removedAt} = period;
	return isShown(period, history) && shown
		? {...shown, day: through, arrived: removedAt, isShown: true}
		: settledBalance(period);
}

function settledBalance({through, settled, removedAt}: RemovedBankPeriod): Balance | null {
	return settled && {...settled, day: through, arrived: removedAt};
}

function daysToCount({from, through, balance}: Segment): CoveredPeriod {
	return {from, through, firstPayment: null, opening: null, stated: balance && decidesAlone(balance)};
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

function outside({from, through}: Stretch, segments: readonly Segment[], part: CoveredPeriod): CoveredPeriod[] {
	const isApart = part.from > through || part.through < from;
	if (through === NO_LAST_DAY || isApart) return [part];
	const nextDay = addDays(through, 1);
	return [
		...(part.from < from ? [{...part, through: firstSegment(segments, from).through, stated: null}] : []),
		...(part.through > through ? [{...part, from: nextDay, firstPayment: nextDay, opening: null}] : []),
	];
}

function newestFirst(one: Balance | 'current', other: Balance | 'current'): number {
	if (one === 'current' || other === 'current') return Number(other === 'current') - Number(one === 'current');
	return other.day.localeCompare(one.day) || other.arrived.localeCompare(one.arrived);
}
