import {addDays} from '@core/time/days';
import {
	type FileAnchor,
	type StatedAnchor,
	formatUnits,
	newerBalanceAnchor,
	newestFileAnchor,
	toUnits,
} from '@modules/banking/connections/file-account-balance';
import {linkedDays} from '@modules/banking/reports/balances-across-gaps';
import {paymentsOf} from '@modules/banking/reports/payments-between';
import {type AccountHistory, balanceOn, periodsOnceRemoved} from '@modules/banking/reports/removed-bank-balances';
import {settledPeriods} from '@modules/banking/sync/removed-bank-periods';
import {matchFor, storedMatchCandidate, storedMatchRow} from '@modules/banking/transactions/bank-transaction-matcher';

import {type Fact, type Payment, type Value, balanceWorkedOut, paidBetween} from './balance-worked-out';

type Balances = {booked?: number; available?: number};

export type Link = Balances & {
	from: string;
	through: string;
	payments?: Payment[];
	failed?: boolean;
	dated?: string;
	before?: {from: string; through: string; booked: number};
	balanceOnly?: Balances & {day: string};
	runningOn?: string;
};

const units = (amount: number) => toUnits(String(amount));
const instant = (step: number) => new Date(Date.UTC(2021, 0, 1 + step)).toISOString();
const shownOf = ({booked, available}: Balances): Value => ({amount: (available ?? booked)!, holds: 'all'});
const ownOf = ({booked, available}: Balances): Value =>
	booked === undefined ? {amount: available!, holds: 'all'} : {amount: booked, holds: []};
const matchFields = ({day, amount}: Payment) => ({
	amount: String(amount),
	currency: 'EUR',
	bookingDate: day,
	valueDate: day,
	entryReference: null,
});

export class BalanceStory {
	private history: AccountHistory = {current: null, linked: [], removed: [], statements: []};
	private facts: Fact[] = [];
	private typed: Payment | null = null;
	private newestRemoval: number | null = null;
	private payments: Payment[] = [];
	private step = 0;
	private bank: Link | null = null;
	private stated: (StatedAnchor & {removedAt?: string}) | null = null;
	private row: FileAnchor | null = null;
	private statementAnchor: FileAnchor | null = null;

	link(bank: Link): this {
		const {from, through, payments = [], failed = false, dated = through, before, balanceOnly, runningOn} = bank;
		this.step++;
		this.bank = bank;
		this.payments = [...this.payments, ...payments];
		[this.typed, this.newestRemoval] = [null, null];
		const by = {by: 'linked bank' as const, at: this.step};
		if (before) {
			const value = ownOf(before);
			this.facts.push({
				...by,
				from: before.from,
				day: before.through,
				by: 'linked bank, earlier',
				shown: value,
				own: value,
			});
		}
		const [shown, own] = [shownOf(balanceOnly ?? bank), ownOf(bank)];
		this.facts.push({...by, from: failed ? null : from, day: failed ? dated : through, shown, own});
		if (balanceOnly) this.facts.push({...by, from: null, day: balanceOnly.day, shown, own: ownOf(balanceOnly)});
		if (runningOn) this.row = {date: runningOn, amount: String(shownOf(bank).amount)};
		const earlier = before && {
			...linkedDays(before.from),
			through: before.through,
			stated: {day: before.through, amount: String(before.booked), use: 'restarts' as const, holds: []},
		};
		this.history = {
			...this.history,
			removed: settledPeriods(this.history.removed),
			current: {day: balanceOnly?.day ?? dated, units: units(shown.amount), source: 'bank'},
			linked: [...(earlier ? [earlier] : []), ...(failed ? [] : [linkedDays(from)])],
		};
		return this;
	}

	remove(): this {
		const {from, through, booked, available, failed, before, balanceOnly} = this.bank!;
		const lastBalances = balanceOnly ?? {booked, available};
		this.step++;
		const own = this.facts.filter(({by}) => by.startsWith('linked bank'));
		const shown = own.map(({day}) => this.valueOn(day) ?? undefined);
		own.forEach((fact, index) => Object.assign(fact, {by: 'removed bank', shown: shown[index], at: this.step}));
		this.newestRemoval = this.step;
		this.bank = null;
		const settledBy = (balances: Balances) => {
			const {amount, holds} = ownOf(balances);
			return {amount: String(amount), holds: holds === 'all' ? holds : []};
		};
		const periods = [
			...(before ? [{...before, settled: settledBy(before)}] : []),
			...(failed ? [] : [{from, through, settled: settledBy({booked, available})}]),
		];
		const ofCurrentDay = settledBy(lastBalances);
		const removed = periodsOnceRemoved(
			this.history,
			{periods, ofCurrentDay},
			instant(this.step),
			this.storedPayments(),
		);
		const {day, units: left} = this.history.current!;
		this.stated = {date: day, amount: formatUnits(left), removedAt: instant(this.step)};
		this.history = {...this.history, linked: [], removed};
		return this.recompute();
	}

	type(day: string, amount: number): this {
		this.step++;
		this.typed = {day, amount};
		this.newestRemoval = null;
		this.stated = {date: day, amount: String(amount)};
		this.history = {...this.history, removed: settledPeriods(this.history.removed)};
		return this.recompute();
	}

	statement(from: string, through: string, opening: number, rows: Payment[] = []): this {
		this.step++;
		const {added: addedRows, pending} = this.importedRows(rows);
		this.payments = [...this.payments, ...addedRows];
		const early = pending.filter(({day}) => day < from).reduce((sum, {amount}) => sum + amount, 0);
		const closing = opening + early + paidBetween(this.payments, addDays(from, -1), through, pending);
		const value: Value = {amount: closing, holds: pending};
		this.facts.push({from, day: through, by: 'statement', at: this.step, shown: value, own: value});
		const importedAt = instant(this.step);
		const {current} = this.history;
		const isNewer = !current || through > current.day || (this.newestRemoval !== null && through === current.day);
		if (!this.bank && isNewer) [this.typed, this.newestRemoval] = [null, null];
		if (!this.bank && through >= (this.statementAnchor?.date ?? ''))
			this.statementAnchor = {date: through, amount: String(closing), importedAt};
		const stated = {day: through, amount: String(closing), holds: 'as proven' as const};
		const added = {from, through, firstPayment: from, opening: String(opening), importedAt, stated};
		this.history = {...this.history, statements: [...this.history.statements, added]};
		return this.recompute();
	}

	csvWithoutBalances(rows: Payment[]): this {
		this.step++;
		this.payments = [...this.payments, ...this.importedRows(rows).added];
		return this.recompute();
	}

	withoutStatement(from: string, through: string, opening: number): this {
		const {history, facts, typed, newestRemoval, statementAnchor} = this;
		this.statement(from, through, opening);
		Object.assign(this, {history, facts: facts.slice(0, -1), typed, newestRemoval, statementAnchor});
		return this;
	}

	storedInOtherOrder(): this {
		this.history = {...this.history, removed: this.history.removed.toReversed()};
		return this;
	}

	shown(day: string): number | null {
		const {current} = this.history;
		const found = balanceOn(this.history, day, this.storedPayments());
		if (!found) return null;
		const paidSince = units(paidBetween(this.payments, current!.day, day, 'all'));
		return Number(formatUnits(found.units + paidSince));
	}

	workedOut(day: string): number | null {
		return this.valueOn(day)?.amount ?? null;
	}

	private valueOn(day: string) {
		const {facts, typed, newestRemoval, payments} = this;
		return balanceWorkedOut({facts, typed, newestRemoval, payments}, day);
	}

	private recompute(): this {
		if (this.bank) return this;
		const {row, statementAnchor, stated} = this;
		const anchor = newerBalanceAnchor(newestFileAnchor(row, statementAnchor), stated)!;
		const keptSource = stated?.removedAt ? 'removed' : 'stated';
		const source = anchor.source === 'file' ? 'file' : keptSource;
		this.history = {...this.history, current: {day: anchor.date, units: toUnits(anchor.amount), source}};
		return this;
	}

	private importedRows(rows: Payment[]): {added: Payment[]; pending: Payment[]} {
		const stored = this.payments.map((payment, index) =>
			storedMatchCandidate({
				...matchFields(payment),
				id: String(index),
				createdAt: new Date(index),
				importId: null,
			}),
		);
		const {outcomes} = matchFor(
			'confirmedStatement',
			rows.map((row) => storedMatchRow(matchFields(row))),
			stored,
		);
		const matched = outcomes.flatMap((outcome) =>
			outcome.kind === 'matched' ? this.payments[Number(outcome.existingId)] : [],
		);
		return {
			added: rows.filter((_row, index) => outcomes[index].kind === 'new'),
			pending: matched.filter(({isPending}) => isPending),
		};
	}

	private storedPayments() {
		return paymentsOf(
			this.payments.map(({day, amount, isPending}, index) => ({
				day,
				units: units(amount),
				pendingId: isPending ? String(index) : null,
			})),
		);
	}
}
