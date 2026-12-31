import {addDays, daysApart, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import {
	type OwnBalance,
	type RemovedBankPeriod,
	periodWithCurrent,
	periodsWithPayments,
} from '../sync/removed-bank-periods';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import {type CurrentBalance, type DayBalance, coversFirstDay} from './balances-across-gaps';
import type {Payments} from './payments-between';

export type OwnPeriod = {from: string; through: string; own: OwnBalance | null; available: Fact | null};

export type AccountHistory = {
	current: CurrentBalance | null;
	linked: readonly CoveredPeriod[];
	linkedPeriods: readonly OwnPeriod[];
	removed: readonly RemovedBankPeriod[];
	statements: readonly CoveredPeriod[];
};

export type Balance = Omit<DayBalance, 'day'>;

type Fact = {day: string; units: bigint};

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

const DAYS_A_BANK_SENDS_LATE = 5;

const NOW = '9999';

export function sourcesOf(history: AccountHistory, payments: Payments): Source[] {
	const {current, removed, linkedPeriods} = history;
	const statements = history.statements.flatMap((days) => statementSource(days, payments) ?? []);
	const shownSince = current?.source === 'removed' ? periodWithCurrent(removed)?.removedAt : undefined;
	const synced = periodsWithPayments(removed);
	const lastRemoved = synced.filter(({removedAt}) => removedAt === shownSince);
	const lastDay = lastRemoved.reduce((last, {through}) => laterDate(last, through), '');
	const isStillShown = ({from, shown}: Pick<RemovedBankPeriod, 'shown'> & {from: string}) =>
		current !== null && shown !== null && onScreen(current, payments)(addDays(from, -1)).units === toUnits(shown);
	const asShown = lastRemoved
		.filter(isStillShown)
		.filter(
			({from, removedAt}) =>
				!statements.some((each) => each.arrived > removedAt && overlaps(each, {from, through: lastDay})),
		)
		.flatMap(({from, through, shown, removedAt: arrived}): Source[] => {
			if (shown === null) return [];
			const on = countOn({day: addDays(from, -1), units: toUnits(shown)}, 'all', payments);
			return [{from, through, rank: 'as shown', arrived, facts: [], on}];
		});
	const own = [
		...synced.map((period) => ({...period, arrived: period.removedAt})),
		...linkedPeriods.map((period) => ({...period, arrived: NOW})),
	].flatMap((period) => (period.own ? {...period, own: period.own} : []));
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

export function paid(payments: Payments, holds: Balance['holds'], from: string, to: string): bigint {
	const {between, bookedBetween} = payments;
	return signed(holds === 'all' ? (after, through) => between(after, through, holds) : bookedBetween)(from, to);
}

export function countOn({day: opened, units}: Fact, holds: Balance['holds'], payments: Payments) {
	return (day: string): Balance => ({units: units + paid(payments, holds, opened, day), holds});
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": a bank's balance on screen holds pending payments, a file's or a typed one only what is booked.
export function onScreen(current: CurrentBalance, payments: Payments): (day: string) => Balance {
	const isOfBank = current.source === 'bank' || current.source === 'removed';
	return countOn(current, isOfBank ? 'all' : [], payments);
}

function oneDaySource({through: day, own, removedAt: arrived}: RemovedBankPeriod, payments: Payments): Source[] {
	if (!own) return [];
	const on = countOn({day, units: toUnits(own.closing)}, [], payments);
	return [{from: day, through: day, rank: 'one day', arrived, facts: [], on}];
}

export function provenBy({opening, stated, ...days}: CoveredPeriod, payments: Payments): Balance['holds'] | null {
	if (opening === null || !stated) return null;
	const {day, amount} = stated;
	const between = toUnits(amount) - toUnits(opening);
	const holds: Array<Balance['holds']> = [[], 'all'];
	return holds.find((each) => paid(payments, each, openedOn(days), day) === between) ?? null;
}

function openedOn(days: Pick<CoveredPeriod, 'from' | 'firstPayment'>): string {
	return coversFirstDay(days) ? addDays(days.from, -1) : days.from;
}

function statementSource(days: CoveredPeriod, payments: Payments): Source | null {
	const holds = provenBy(days, payments);
	if (!holds) return null;
	const {from, through, opening, stated, importedAt: arrived = ''} = days;
	const on = countOn({day: openedOn(days), units: toUnits(opening!)}, holds, payments);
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
		return {...days, rank: 'available alone', facts: [], on: countOn(opened, 'all', payments)};
	const recorded = countOn(opened, [], payments);
	const withLatePayments = countOn({day: through, units: toUnits(own.closing)}, [], payments);
	const agreeing = [recorded, withLatePayments].find((on) => inside.some(({day, units}) => on(day).units === units));
	const isAlmostOver = first !== undefined && daysApart(first.day, through) <= DAYS_A_BANK_SENDS_LATE;
	const ofAvailable = isAlmostOver ? (agreeing ?? (() => null)) : countOn(first ?? opened, [], payments);
	const untilFirst = kind === 'booked' ? (agreeing ?? recorded) : ofAvailable;
	const on = (day: string) => {
		const fact = inside.findLast((each) => each.day <= day);
		return (fact ? countOn(fact, [], payments) : untilFirst)(day);
	};
	const opening = kind === 'booked' ? untilFirst(before) : null;
	return {...days, rank: kind, facts: opening ? [{day: before, units: opening.units}] : [], on};
}
