import {laterDate} from '@core/time/days';

import type {BankAccount} from '../bank-account.entity';
import type {AccountStatements} from '../transactions/imported-row-records';

export type StatedBalance = {
	bankAccountId: BankAccount['id'];
	day: string;
	amount: string;
	from: string | null;
	opening: string | null;
	reportedByBank: boolean;
};

export type UncoveredDays = {bankAccountId: BankAccount['id']; from: string; to: string};

export type StatedBalances = {balances: StatedBalance[]; gaps: UncoveredDays[]};

export function joinStatedBalances(breaks: StatedBalances, accounts: readonly AccountStatements[]): StatedBalances {
	const balances: StatedBalance[] = [];
	const gaps = [...breaks.gaps];
	for (const account of accounts) {
		const {bankAccountId} = account;
		const stated = statementBalances(account);
		balances.push(...stated.filter(({day}) => !isCoveredBySync(day, account)));
		gaps.push(...account.gaps.map((gap) => ({bankAccountId, ...gap})));
		const hasBreak = breaks.gaps.some((gap) => gap.bankAccountId === bankAccountId);
		const beforeSync = hasBreak ? null : daysBeforeSync(stated, account);
		if (beforeSync) gaps.push(beforeSync);
	}
	const isStatedOn = (fromBank: StatedBalance) =>
		balances.some(({bankAccountId, day}) => bankAccountId === fromBank.bankAccountId && day === fromBank.day);
	return {balances: [...breaks.balances.filter((fromBank) => !isStatedOn(fromBank)), ...balances], gaps};
}

function statementBalances({bankAccountId, closingBalances}: AccountStatements): StatedBalance[] {
	return oneBalancePerDay(
		closingBalances.map(({date, ...balance}) => ({...balance, bankAccountId, day: date, reportedByBank: false})),
	);
}

type SyncedAccount = Pick<AccountStatements, 'isLinked' | 'syncCoveredFrom' | 'syncCoveredThrough'>;

// apps/api/docs/totals-and-reports.md, "Balances over time": a statement's balance counts only on days bank sync does not cover.
function isCoveredBySync(day: string, {isLinked, syncCoveredFrom, syncCoveredThrough}: SyncedAccount): boolean {
	if (!syncCoveredFrom || !syncCoveredThrough) return false;
	return day >= syncCoveredFrom && (isLinked || day <= syncCoveredThrough);
}

function daysBeforeSync(
	stated: readonly StatedBalance[],
	{bankAccountId, syncCoveredFrom}: AccountStatements,
): UncoveredDays | null {
	if (!syncCoveredFrom) return null;
	const [last] = stated.filter(({day}) => day < syncCoveredFrom).sort((one, other) => (one.day < other.day ? 1 : -1));
	if (!last) return null;
	const [next] = stated
		.filter(({day}) => day >= syncCoveredFrom)
		.sort((one, other) => (one.day < other.day ? -1 : 1));
	if (next?.opening === last.amount) return null;
	const covered = next?.from && next.from < syncCoveredFrom ? next.from : syncCoveredFrom;
	return {bankAccountId, from: last.day, to: laterDate(covered, last.day)};
}

export function oneBalancePerDay(newestFirst: readonly StatedBalance[]): StatedBalance[] {
	const byDay = new Map<string, StatedBalance>();
	for (const stated of newestFirst) {
		const known = byDay.get(stated.day);
		if (!known || isLaterStatement(stated, known)) byDay.set(stated.day, stated);
	}
	const kept = [...byDay.values()].map((stated) => fromItsLongestStatement(stated, newestFirst));
	return kept.filter((stated) => !kept.some((later) => isPartOfDay(stated, later)));
}

function isLaterStatement(one: StatedBalance, other: StatedBalance): boolean {
	return one.amount !== other.amount && one.from !== null && (other.from === null || one.from > other.from);
}

function fromItsLongestStatement(stated: StatedBalance, all: readonly StatedBalance[]): StatedBalance {
	return all
		.filter(({day, amount, from}) => day === stated.day && amount === stated.amount && from !== null)
		.reduce((longest, other) => (longest.from === null || other.from! < longest.from ? other : longest), stated);
}

// apps/api/docs/totals-and-reports.md, "Balances over time": a balance stated without its opening one can be from the middle of its day, so the rows win where a later statement holds that day too.
function isPartOfDay(stated: StatedBalance, later: StatedBalance): boolean {
	return (
		stated.opening === null &&
		!stated.reportedByBank &&
		later.day > stated.day &&
		later.from !== null &&
		later.from <= stated.day
	);
}
