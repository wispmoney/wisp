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
import {
	type AccountHistory,
	balanceOn,
	periodsOnceRemoved,
	withoutPending,
} from '@modules/banking/reports/removed-bank-balances';
import {settledPeriods} from '@modules/banking/sync/removed-bank-periods';
import {
	type MatchOutcome,
	matchFor,
	storedMatchCandidate,
	storedMatchRow,
} from '@modules/banking/transactions/bank-transaction-matcher';

import type {Told} from './balance-ledger';

export type Payment = {day: string; amount: number; isPending?: boolean; bookedOn?: string; isGone?: boolean};

type Value = {amount: number; holds: 'all' | readonly Payment[]};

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
	replaced?: Payment[];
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
	private payments: Payment[] = [];
	private readonly storedAt = new Map<Payment, string>();
	private step = 0;
	private bank: Link | null = null;
	private stated: (StatedAnchor & {removedAt?: string}) | null = null;
	private row: FileAnchor | null = null;
	private statementAnchor: FileAnchor | null = null;

	link(bank: Link): this {
		const {
			from,
			through,
			payments = [],
			failed = false,
			dated = through,
			before,
			balanceOnly,
			runningOn,
			replaced = [],
		} = bank;
		this.step++;
		this.bank = bank;
		for (const payment of replaced) payment.isGone = true;
		this.store(this.notStored(payments));
		const shown = shownOf(balanceOnly ?? bank);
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
		this.bank = null;
		const settledBy = (balances: Balances) => {
			const {amount, holds} = ownOf(balances);
			const isAvailable = holds === 'all';
			return {
				amount: String(amount),
				holds: isAvailable ? holds : [],
				kind: isAvailable ? ('available' as const) : ('booked' as const),
			};
		};
		const stored = this.storedPayments();
		const ownPeriod = (days: {from: string; through: string}, balances: Balances) => ({
			...days,
			settled: withoutPending(settledBy(balances), days, stored),
		});
		const periods = [
			...(before ? [ownPeriod({from: before.from, through: before.through}, before)] : []),
			...(failed ? [] : [ownPeriod({from, through}, {booked, available})]),
		];
		const ofCurrentDay = settledBy(lastBalances);
		const removed = periodsOnceRemoved(this.history, {periods, ofCurrentDay}, instant(this.step), stored);
		const {day, units: left} = this.history.current!;
		this.stated = {date: day, amount: formatUnits(left), removedAt: instant(this.step)};
		this.history = {...this.history, linked: [], removed};
		return this.recompute();
	}

	type(day: string, amount: number): this {
		this.step++;
		this.stated = {date: day, amount: String(amount)};
		this.history = {...this.history, removed: settledPeriods(this.history.removed)};
		return this.recompute();
	}

	statement(from: string, through: string, opening: number, rows: Payment[] = [], stated?: number): this {
		this.step++;
		const {added: addedRows, pending} = this.importedRows(rows);
		this.store(addedRows);
		const early = pending.filter(({day}) => day < from).reduce((sum, {amount}) => sum + amount, 0);
		const closing = stated ?? opening + early + paidBetween(this.payments, addDays(from, -1), through, pending);
		const importedAt = instant(this.step);
		if (!this.bank && through >= (this.statementAnchor?.date ?? ''))
			this.statementAnchor = {date: through, amount: String(closing), importedAt};
		const firstPayment = stated === undefined ? from : (rows.map(({day}) => day).sort()[0] ?? null);
		const balance = {day: through, amount: String(closing), holds: 'as proven' as const};
		const added = {from, through, firstPayment, opening: String(opening), importedAt, stated: balance};
		this.history = {...this.history, statements: [...this.history.statements, added]};
		return this.recompute();
	}

	hears(told: Told): this {
		if ('link' in told) return this.link(told.link);
		if ('remove' in told) return this.remove();
		if ('typed' in told) return this.type(told.typed.day, told.typed.amount);
		const {from, through, opening, closing, rows} = told.statement;
		return this.statement(from, through, opening, rows, closing);
	}

	csvWithoutBalances(rows: Payment[]): this {
		this.step++;
		this.store(this.importedRows(rows).added);
		return this.recompute();
	}

	withoutStatement(from: string, through: string, opening: number): this {
		const {history, statementAnchor} = this;
		this.statement(from, through, opening);
		Object.assign(this, {history, statementAnchor});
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

	private recompute(): this {
		if (this.bank) return this;
		const {row, statementAnchor, stated} = this;
		const anchor = newerBalanceAnchor(newestFileAnchor(row, statementAnchor), stated)!;
		const keptSource = stated?.removedAt ? 'removed' : 'stated';
		const source = anchor.source === 'file' ? 'file' : keptSource;
		this.history = {...this.history, current: {day: anchor.date, units: toUnits(anchor.amount), source}};
		return this;
	}

	private store(payments: readonly Payment[]) {
		this.payments = [...this.payments, ...payments];
		for (const payment of payments) this.storedAt.set(payment, instant(this.step));
	}

	private notStored(payments: readonly Payment[]): Payment[] {
		const stored = this.payments.filter(({isPending, isGone}) => !isPending && !isGone);
		return payments.filter(({day, amount, isPending}) => {
			const same = stored.findIndex((each) => !isPending && each.day === day && each.amount === amount);
			if (same >= 0) stored.splice(same, 1);
			return same < 0;
		});
	}

	private importedRows(rows: Payment[]): {added: Payment[]; pending: Payment[]} {
		const stored = this.payments.flatMap((payment, index) =>
			payment.isGone
				? []
				: storedMatchCandidate({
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
		const taken = new Set(outcomes.flatMap((outcome) => (outcome.kind === 'matched' ? outcome.existingId : [])));
		const answered = new Set<number>();
		const matched = outcomes.flatMap((outcome, index) => {
			const id = outcome.kind === 'matched' ? outcome.existingId : this.answeredAsSame(outcome, taken);
			if (id === null) return [];
			taken.add(id);
			answered.add(index);
			const payment = this.payments[Number(id)];
			const {day} = rows[index];
			if (payment.isPending) payment.bookedOn = [payment.bookedOn ?? day, day].sort()[0];
			return payment;
		});
		return {
			added: rows.filter((_row, index) => outcomes[index].kind !== 'matched' && !answered.has(index)),
			pending: matched.filter(({isPending}) => isPending),
		};
	}

	private answeredAsSame(outcome: MatchOutcome, taken: ReadonlySet<string>): string | null {
		const candidates = outcome.kind === 'doubtful' ? outcome.candidateIds : [];
		return candidates.find((id) => !taken.has(id) && this.payments[Number(id)].isPending) ?? null;
	}

	private storedPayments() {
		return paymentsOf(
			this.payments.flatMap((payment, index) => {
				const {day, amount, isPending, isGone, bookedOn = null} = payment;
				const pending = isPending ? {id: String(index), bookedOn} : null;
				return isGone ? [] : {day, units: units(amount), pending, storedAt: this.storedAt.get(payment)!};
			}),
		);
	}
}

export function paidBetween(
	payments: readonly Payment[],
	after: string,
	through: string,
	holds: Value['holds'] = [],
): number {
	return payments
		.filter((payment) => !payment.isPending || holds === 'all' || holds.includes(payment))
		.filter(({day, isGone}) => !isGone && day > after && day <= through)
		.reduce((sum, {amount}) => sum + amount, 0);
}
