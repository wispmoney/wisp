import {addDays} from '@core/time/days';

import {formatUnits, toUnits} from '../connections/file-account-balance';
import {
	type RemovedBankPeriod,
	periodWithCurrent,
	periodsWithPayments,
	settledPeriods,
} from '../sync/removed-bank-periods';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import {
	type BalanceStretch,
	type BookedBetween,
	type CurrentBalance,
	NO_LAST_DAY,
	countBackOverCoveredDays,
	followsFromPayments,
	joinCoveredDays,
	linkedDays,
	withDayBalance,
} from './balances-across-gaps';

export type AccountHistory = {
	current: CurrentBalance | null;
	linked: readonly CoveredPeriod[];
	removed: readonly RemovedBankPeriod[];
	statements: readonly CoveredPeriod[];
};

export type OwnPeriod = Pick<RemovedBankPeriod, 'from' | 'through' | 'settled'>;

type WithCurrent = AccountHistory & {current: CurrentBalance};

type Balance = {day: string; amount: string; arrived: string; isShown?: boolean};

type Part = {days: CoveredPeriod; by: 'linked bank' | 'removed bank' | 'statement'; balance: Balance | null};

type Stretch = {from: string; through: string; parts: Part[]};

const NOW = '9999';

const OPEN: Balance = {day: NO_LAST_DAY, amount: '0', arrived: NOW};

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": one balance per connected stretch counts back, then balances of one day are laid over it.
export function accountStretches(history: AccountHistory, bookedBetween: BookedBetween): BalanceStretch[] {
	const {linked, removed, statements} = history;
	const current = history.current ?? newestStoredBalance(history);
	if (!current) return [];
	if (removed.length === 0)
		return countBackOverCoveredDays(current, joinCoveredDays([...linked, ...statements]), bookedBetween);
	const isProven = (days: CoveredPeriod) => followsFromPayments(days, bookedBetween);
	const stretches = connectedStretches({...history, current, statements: statements.filter(isProven)});
	const {alone, laidOver} = balancesOfOneDay({...history, current}, stretches);
	const unproven = stretches.reduce<readonly CoveredPeriod[]>(
		(left, stretch) => left.flatMap((part) => separatedFrom(stretch, part)),
		statements.filter((days) => !isProven(days)),
	);
	const blocks = joinCoveredDays([...stretches.flatMap(daysToCount), ...alone, ...unproven]);
	return laidOver.reduce(
		(counted, {day, amount}) => withDayBalance(counted, {day, units: toUnits(amount)}, current, bookedBetween),
		countBackOverCoveredDays(current, blocks, bookedBetween),
	);
}

export function balanceOn(history: AccountHistory, day: string, bookedBetween: BookedBetween): bigint | null {
	const [stretch] = accountStretches(history, bookedBetween)
		.filter(({through}) => through >= day)
		.sort((one, other) => one.through.localeCompare(other.through));
	const counted = stretch ?? (history.current && {through: history.current.day, units: history.current.units});
	if (!counted || counted.units === null) return null;
	return counted.units - bookedBetween(day, counted.through);
}

export function periodsOnceRemoved(
	history: AccountHistory,
	own: readonly OwnPeriod[],
	removedAt: string,
	bookedBetween: BookedBetween,
): RemovedBankPeriod[] {
	const {current, removed} = history;
	const added = own.map(({from, through, settled}, index) => {
		const period = {from, through, removedAt, holdsCurrent: current !== null && index === own.length - 1};
		const units = from === null ? current && current.units : current && balanceOn(history, through, bookedBetween);
		if (units === null) {
			const movesDaysBefore = from && balanceOn(history, addDays(from, -1), bookedBetween) !== null;
			return {...period, shown: null, settled: movesDaysBefore ? null : settled};
		}
		const shown = formatUnits(units);
		const isFromPeriod = current!.day >= (from ?? through);
		return {...period, shown, settled: settled ?? (isFromPeriod ? shown : null)};
	});
	return [...settledPeriods(removed), ...added];
}

function newestStoredBalance(history: AccountHistory): CurrentBalance | null {
	const [newest] = history.removed.flatMap((period) => storedBalance(period, history) ?? []).sort(newestFirst);
	return newest ? {day: newest.day, units: toUnits(newest.amount), source: 'file'} : null;
}

function connectedStretches(history: WithCurrent): Stretch[] {
	const {linked, removed, statements} = history;
	const kept = periodsWithPayments(removed).map((period): Part => {
		const isOpen = period.holdsCurrent && isShown(period, history);
		const days = {...linkedDays(period.from), ...(!isOpen && {through: period.through})};
		return {days, by: 'removed bank', balance: isOpen ? OPEN : storedBalance(period, history)};
	});
	const byBank = new Map([...linked.map(partOf('linked bank')), ...kept].map((part) => [part.days, part]));
	const stretches: Stretch[] = [];
	for (const {from, through, parts: covered} of joinCoveredDays([...byBank.keys(), ...statements])) {
		const own = covered.map((days) => byBank.get(days) ?? partOf('statement')(days));
		const last = stretches.at(-1);
		const isConnected = last && from <= addDays(last.through, 1) && newestOf(last.parts)?.by !== 'statement';
		if (isConnected) Object.assign(last, {through, parts: [...last.parts, ...own]});
		else stretches.push({from, through, parts: own});
	}
	return stretches;
}

function partOf(by: Part['by']) {
	return (days: CoveredPeriod): Part => {
		const {through, stated, importedAt = ''} = days;
		if (through === NO_LAST_DAY) return {days, by, balance: OPEN};
		return {days, by, balance: stated && {day: through, amount: stated.amount, arrived: importedAt}};
	};
}

function anchorOf({parts}: Stretch): Part | null {
	const shownSince = parts.find(({balance}) => balance?.isShown)?.balance?.arrived ?? '';
	return newestOf(parts.filter(({by, balance}) => by !== 'statement' || (balance?.arrived ?? '') >= shownSince));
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
	const amount = showsIt ? (shown ?? settled) : settled;
	return amount === null ? null : {day: through, amount, arrived: removedAt, isShown: showsIt};
}

function daysToCount(stretch: Stretch): CoveredPeriod[] {
	const {from, through, parts} = stretch;
	if (!holdsRemovedBank(stretch)) return parts.map(({days}) => days);
	const {day, amount} = anchorOf(stretch)?.balance ?? OPEN;
	const stated = day === NO_LAST_DAY ? null : {day, amount, byBank: 'keeps' as const};
	return [
		...parts.map(({days}) => ({...days, stated: null})),
		{from, through, firstPayment: null, opening: null, stated},
	];
}

function holdsRemovedBank({parts}: Stretch): boolean {
	return parts.some(({by}) => by === 'removed bank');
}

function balancesOfOneDay(history: WithCurrent, stretches: readonly Stretch[]) {
	const {current, linked, removed} = history;
	const {day: today, units, source} = current;
	const newest = {day: today, amount: formatUnits(units), arrived: NOW};
	const stretchOf = (day: string) => stretches.find(({from, through}) => from <= day && day <= through);
	const isLinked = linked.some(({through}) => through === NO_LAST_DAY);
	const isObserved = source === 'file' ? stretchOf(today) : source === 'bank' && !isLinked;
	const stored = removed.filter(({from}) => from === null).flatMap((period) => storedBalance(period, history) ?? []);
	const balances = [...(isObserved ? [newest] : []), ...stored]
		.sort(newestFirst)
		.filter(({day}, index, all) => all.findIndex((other) => other.day === day) === index);
	const alone = balances
		.filter(({day}) => !stretchOf(day))
		.map(({day, amount}): CoveredPeriod => {
			const stated = {day, amount, byBank: 'keeps' as const};
			return {from: day, through: day, firstPayment: null, opening: null, stated};
		});
	const laidOver = balances.filter((balance) => {
		const stretch = stretchOf(balance.day);
		const anchor = stretch && anchorOf(stretch)?.balance;
		const isTyped = source === 'stated' && balance.day >= today;
		return stretch && !isTyped && (!anchor || newestFirst(balance, anchor) < 0);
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

function newestFirst(one: Balance, other: Balance): number {
	return other.day.localeCompare(one.day) || other.arrived.localeCompare(one.arrived);
}
