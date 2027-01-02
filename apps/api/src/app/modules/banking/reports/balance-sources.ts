import {addDays, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import type {ShownBalances} from '../sync/last-account-sync.service';
import {
	type OwnBalance,
	type RemovedBankPeriod,
	periodWithCurrent,
	periodsWithPayments,
} from '../sync/removed-bank-periods';
import {earliestSentDay} from '../sync/sync-coverage';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import type {Payments} from './payments-between';

export type Fact = {day: string; units: bigint};

export type ShownBalance = Fact & {holdsPending: boolean};

export type CurrentBalance = ShownBalance & {source: 'bank' | 'stated' | 'file'};

export type OwnPeriod = {from: string; through: string; own: OwnBalance | null; available: Fact | null};

export type LinkedBank = {
	periods: readonly OwnPeriod[];
	ofCurrentDay: OwnBalance | null;
	lastWithPayments: ShownBalance | null;
	broughtBy: ShownBalances['broughtBy'];
	readAt: string;
};

export type AccountHistory = {
	current: CurrentBalance | null;
	linked: LinkedBank | null;
	removed: readonly RemovedBankPeriod[];
	statements: readonly CoveredPeriod[];
};

export type HistoryOnceRemoved = Omit<AccountHistory, 'linked'>;

export type Balance = {units: bigint; holdsPending: boolean};

export type BalanceStretch = {through: string; units: bigint | null; holdsPending: boolean};

type Days = {from: string; through: string};

type Rank = 'one day' | 'as shown' | 'statement' | 'booked' | 'available' | 'available alone';

export type Source = Days & {
	rank: Rank;
	arrived: string;
	facts: readonly Fact[];
	on: (day: string) => Balance | null;
};

type OwnDays = Days & {own: OwnBalance; arrived: string};

const RANKS: readonly Rank[] = ['one day', 'as shown', 'statement', 'booked', 'available', 'available alone'];

export function sourcesOf(history: HistoryOnceRemoved, payments: Payments): Source[] {
	const {current, removed} = history;
	const statements = history.statements.flatMap((days) => statementSource(days, payments) ?? []);
	const shownSince = current?.source === 'bank' ? periodWithCurrent(removed)?.removedAt : undefined;
	const synced = periodsWithPayments(removed);
	const lastRemoved = synced.filter(({removedAt}) => removedAt === shownSince);
	const lastDay = lastRemoved.reduce((last, {through}) => laterDate(last, through), '');
	const syncedFrom = lastRemoved.find(({through}) => through === lastDay)?.from;
	const asShown = lastRemoved.flatMap((period): Source[] => {
		const {from, through, shown, removedAt: arrived, shownBy, isBookedOnly = false} = period;
		const reported = shownBy && {...shownBy, units: toUnits(shownBy.amount), holdsPending: !isBookedOnly};
		const onScreen = reported
			? keepReported(reported, syncedFrom, payments)
			: current && countOnShown(current, syncedFrom, payments);
		const sinceReported = reported ? payments.daysBetween(reported.day, through) : [];
		const isStillShown =
			onScreen !== null &&
			shown !== null &&
			openingOnScreen(onScreen, {from, syncedFrom}, payments) === toUnits(shown);
		const isOvertaken = statements.some(
			(each) => each.arrived > arrived && overlaps(each, {from, through: lastDay}),
		);
		return isStillShown && !isOvertaken
			? [
					{
						from,
						through,
						rank: 'as shown',
						arrived,
						facts: sinceReported.map((day) => ({day, units: onScreen(day).units})),
						on: onScreen,
					},
				]
			: [];
	});
	const own = synced.flatMap((period) => (period.own ? {...period, own: period.own, arrived: period.removedAt} : []));
	const ownSources = (kind: OwnBalance['kind'], facts: readonly Fact[]) =>
		own.filter((period) => period.own.kind === kind).map((period) => ownSource(period, facts, payments));
	const booked = ownSources('booked', factsOf(statements));
	const available = ownSources('available', factsOf([...statements, ...booked]));
	const covering = [...statements, ...asShown, ...booked, ...available];
	const ofOneDay = removed
		.filter(({from, removedAt}) => from === null && removedAt !== shownSince)
		.filter(
			({through: day, own: ofDay}) =>
				ofDay?.kind === 'booked' || !covering.some((each) => each.rank === 'booked' && isIn(day, each)),
		)
		.flatMap((period) => oneDaySource(period, payments))
		.filter(({from: day, arrived}) =>
			covering.filter((each) => isIn(day, each)).every((each) => each.through === day && each.arrived <= arrived),
		);
	return [...ofOneDay, ...covering];
}

export function firstSource(sources: readonly Source[], day: string): Source | undefined {
	return sources
		.filter(({from, through, rank}) => {
			const opensTheDayBefore = rank === 'statement' || rank === 'booked';
			return isIn(day, {from: opensTheDayBefore ? addDays(from, -1) : from, through});
		})
		.sort(
			(one, other) =>
				RANKS.indexOf(one.rank) - RANKS.indexOf(other.rank) || other.arrived.localeCompare(one.arrived),
		)[0];
}

export function isIn(day: string, {from, through}: Days): boolean {
	return from <= day && day <= through;
}

function overlaps(one: Days, other: Days): boolean {
	return one.from <= other.through && one.through >= other.from;
}

function factsOf(sources: readonly Source[]): Fact[] {
	return sources.flatMap(({facts}) => facts);
}

export function signed(sum: (after: string, through: string) => bigint) {
	return (from: string, to: string) => (from <= to ? sum(from, to) : -sum(to, from));
}

function paid({madeBetween, bookedBetween}: Payments, holdsPending: boolean, from: string, to: string): bigint {
	return signed(holdsPending ? madeBetween : bookedBetween)(from, to);
}

export function countOn({day: opened, units}: Fact, holdsPending: boolean, payments: Payments) {
	return (day: string): Balance => ({units: units + paid(payments, holdsPending, opened, day), holdsPending});
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": a booked balance leaves out the payments its own sync sent as pending.
export function countOnShown(
	{day, units, holdsPending}: ShownBalance,
	syncedFrom: string | null | undefined,
	payments: Payments,
) {
	return countOn({day, units: units + notHeld({holdsPending, syncedFrom}, day, payments)}, holdsPending, payments);
}

function notHeld(
	{holdsPending, syncedFrom}: {holdsPending: boolean; syncedFrom: string | null | undefined},
	day: string,
	payments: Payments,
): bigint {
	if (holdsPending || !syncedFrom) return 0n;
	return payments.pendingBookedWithin(earliestSentDay({from: syncedFrom}), day);
}

export function openingOnScreen(
	onScreen: (day: string) => Balance,
	{from, syncedFrom}: {from: string; syncedFrom: string | null | undefined},
	payments: Payments,
): bigint {
	const before = addDays(from, -1);
	const {units, holdsPending} = onScreen(before);
	return units - notHeld({holdsPending, syncedFrom}, before, payments);
}

// apps/api/docs/totals-and-reports.md, "Reports": from the reported day on, the balance is the reported one.
export function keepReported(reported: ShownBalance, syncedFrom: string | null | undefined, payments: Payments) {
	return (day: string) => countOnShown({...reported, day: laterDate(day, reported.day)}, syncedFrom, payments)(day);
}

function oneDaySource({through: day, own, removedAt: arrived}: RemovedBankPeriod, payments: Payments): Source[] {
	if (!own) return [];
	const on = countOn({day, units: toUnits(own.closing)}, false, payments);
	return [{from: day, through: day, rank: 'one day', arrived, facts: [], on}];
}

export function provenBy(
	{opening, stated, ...days}: CoveredPeriod,
	payments: Payments,
): Pick<Balance, 'holdsPending'> | null {
	if (opening === null || !stated) return null;
	const {day, amount} = stated;
	const between = toUnits(amount) - toUnits(opening);
	const isProven = (holdsPending: boolean) => paid(payments, holdsPending, openedOn(days), day) === between;
	const holdsPending = [false, true].find(isProven);
	return holdsPending === undefined ? null : {holdsPending};
}

function openedOn({from, firstPayment}: Pick<CoveredPeriod, 'from' | 'firstPayment'>): string {
	return firstPayment === from ? addDays(from, -1) : from;
}

function statementSource(days: CoveredPeriod, payments: Payments): Source | null {
	const proven = provenBy(days, payments);
	if (!proven) return null;
	const {from, through, opening, stated, importedAt: arrived = ''} = days;
	const on = countOn({day: openedOn(days), units: toUnits(opening!)}, proven.holdsPending, payments);
	const before = addDays(from, -1);
	const facts = [
		{day: before, units: on(before).units},
		{day: stated!.day, units: toUnits(stated!.amount)},
	];
	return {from, through, rank: 'statement', arrived, facts, on};
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": a statement or booked balance shows whether the bank's balance held a late payment or an overdraft.
function ownSource({from, through, own, arrived}: OwnDays, facts: readonly Fact[], payments: Payments): Source {
	const {kind} = own;
	const days = {from, through, arrived};
	const before = addDays(from, -1);
	const inside = facts
		.filter(({day}) => day >= before && day <= through)
		.sort((one, other) => one.day.localeCompare(other.day));
	const [first] = inside;
	const opened = {day: before, units: toUnits(own.opening)};
	if (kind === 'available' && !first)
		return {...days, rank: 'available alone', facts: [], on: countOn(opened, true, payments)};
	const recorded = countOn(opened, false, payments);
	const withLatePayments = countOn({day: through, units: toUnits(own.closing)}, false, payments);
	const agreeing = [recorded, withLatePayments].find((on) => inside.some(({day, units}) => on(day).units === units));
	const untilFirst = kind === 'booked' || !first ? (agreeing ?? recorded) : countOn(first, false, payments);
	const on = (day: string) => {
		const fact = inside.findLast((each) => each.day <= day);
		return (fact ? countOn(fact, false, payments) : untilFirst)(day);
	};
	const opening = kind === 'booked' ? untilFirst(before) : null;
	return {...days, rank: kind, facts: opening ? [{day: before, units: opening.units}] : [], on};
}
