import {addDays, daysApart} from '@core/time/days';
import {
	type FileAnchor,
	type StatedAnchor,
	formatUnits,
	newerBalanceAnchor,
	newestFileAnchor,
	toUnits,
} from '@modules/banking/connections/file-account-balance';
import type {AccountHistory, Balance, LinkedBank} from '@modules/banking/reports/balance-sources';
import {type StoredPayments, paymentsOf} from '@modules/banking/reports/payments-between';
import {accountStretches, ownBalance, periodsOnceRemoved} from '@modules/banking/reports/removed-bank-balances';
import {periodWithCurrent, settledPeriods} from '@modules/banking/sync/removed-bank-periods';
import {earliestSentDay} from '@modules/banking/sync/sync-coverage';
import {
	type MatchOutcome,
	matchFor,
	storedMatchCandidate,
	storedMatchRow,
} from '@modules/banking/transactions/bank-transaction-matcher';

import type {Told} from './balance-ledger';

export type Payment = {day: string; amount: number; isPending?: boolean; bookedOn?: string; isGone?: boolean};

type Balances = {booked?: number; available?: number};

export type Link = Balances & {
	from: string;
	through: string;
	payments?: Payment[];
	failed?: boolean;
	dated?: string;
	before?: {from: string; through: string; booked: number; available?: number};
	balanceOnly?: Balances & {day: string; dated?: string};
	runningOn?: string;
	replaced?: Payment[];
};

const NEVER = '9999-12-31';
const units = (amount: number) => toUnits(String(amount));
const instant = (step: number) => new Date(Date.UTC(2021, 0, 1 + step)).toISOString();
const shownOf = ({booked, available}: Balances) => available ?? booked;

const matchFields = ({day, amount}: Payment) => ({
	amount: String(amount),
	currency: 'EUR',
	bookingDate: day,
	valueDate: day,
	entryReference: null,
});

export class BalanceStory {
	private history: AccountHistory = {current: null, linked: null, removed: [], statements: []};
	private payments: Payment[] = [];
	private readonly fromFiles = new Map<Payment, string>();
	private readonly listed = new Map<Payment, string>();
	private step = 0;
	private bank: Link | null = null;
	private stated: (StatedAnchor & {removedAt?: string}) | null = null;
	private row: FileAnchor | null = null;
	private statementAnchor: FileAnchor | null = null;

	link(bank: Link): this {
		const {through, payments = [], dated = through, balanceOnly, runningOn, replaced = []} = bank;
		this.step++;
		this.bank = bank;
		for (const {day, amount} of replaced) {
			const alike = this.payments.filter((each) => !each.isGone && each.amount === amount);
			const [nearest] = alike.sort((one, other) => daysApart(one.day, day) - daysApart(other.day, day));
			if (nearest) nearest.isGone = true;
		}
		this.store(this.notStored(payments));
		const shown = shownOf(balanceOnly ?? bank);
		if (runningOn) this.row = {date: runningOn, amount: String(shownOf(bank))};
		const shownDay = balanceOnly?.dated ?? balanceOnly?.day ?? dated;
		const holdsPending = (balanceOnly ?? bank).available !== undefined;
		this.history = {
			...this.history,
			removed: settledPeriods(this.history.removed),
			current: shown === undefined ? null : {day: shownDay, units: units(shown), source: 'bank', holdsPending},
			linked: this.linkedBank(bank),
		};
		return this;
	}

	remove(): this {
		this.step++;
		const {current, linked, removed} = this.history;
		const kept = {current, removed, linked: {...linked!, readAt: instant(this.step)}};
		this.bank = null;
		this.stated = current && {
			date: current.day,
			amount: formatUnits(current.units),
			removedAt: instant(this.step),
		};
		this.history = {...this.history, linked: null, removed: periodsOnceRemoved(kept, this.storedPayments())};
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
		this.store(addedRows, 'file');
		const early = pending.filter(({day}) => day < from).reduce((sum, {amount}) => sum + amount, 0);
		const closing = stated ?? opening + early + paidBetween(this.payments, addDays(from, -1), through, pending);
		const importedAt = instant(this.step);
		if (through >= (this.statementAnchor?.date ?? ''))
			this.statementAnchor = {date: through, amount: String(closing), importedAt, isComplete: true};
		const firstPayment = stated === undefined ? from : (rows.map(({day}) => day).sort()[0] ?? null);
		const balance = {day: through, amount: String(closing)};
		const added = {from, through, firstPayment, opening: String(opening), importedAt, stated: balance};
		this.history = {...this.history, statements: [...this.history.statements, added]};
		return this.recompute();
	}

	hears(told: Told): this {
		if ('link' in told) return this.link(told.link);
		if ('remove' in told) return this.remove();
		if ('typed' in told) return this.type(told.typed.day, told.typed.amount);
		if ('csv' in told) return this.csv(told.csv.rows, told.csv.balance);
		const {from, through, opening, closing, rows} = told.statement;
		return this.statement(from, through, opening, rows, closing);
	}

	csv(rows: Payment[], balance?: Payment): this {
		this.step++;
		this.store(this.importedRows(rows).added, 'file');
		if (balance && balance.day >= (this.row?.date ?? ''))
			this.row = {date: balance.day, amount: String(balance.amount), importedAt: instant(this.step)};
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

	isLinked(): boolean {
		return this.bank !== null;
	}

	onceCorrected(shown: Array<number | null>, days: readonly string[]): Array<number | null> {
		const since = this.history.current?.day ?? NEVER;
		const left = Number(formatUnits(this.notHeldByBank(since)));
		return shown.map((amount, index) => {
			if (amount === null || days[index] < since) return amount;
			return amount + left + paidBetween(this.onDayCounted(), since, days[index], 'all');
		});
	}

	withListedPending(shown: Array<number | null>, days: readonly string[]): Array<number | null> {
		const since = this.history.current?.day ?? NEVER;
		return shown.map((amount, index) => {
			if (amount === null || days[index] < since) return amount;
			return amount + Number(formatUnits(this.notHeldByBank(days[index])));
		});
	}

	hasNewestFromBank(): boolean {
		return this.history.current?.source === 'bank';
	}

	shown(day: string): number | null {
		return this.shownOn([day])[0];
	}

	shownOn(days: readonly string[]): Array<number | null> {
		const {current} = this.history;
		const linked = this.history.linked && {...this.history.linked, readAt: instant(this.step + 1)};
		const balanceOn = balancesOf({...this.history, linked}, this.storedRows());
		return days.map((day) => {
			const found = balanceOn(day);
			if (!found) return null;
			const isAfterFile = found.isNewest && !this.bank;
			const paidSince = isAfterFile
				? units(paidBetween(this.onDayCounted(), current!.day, day, 'all')) + this.notHeldByBank(current!.day)
				: 0n;
			return Number(formatUnits(found.units + paidSince));
		});
	}

	private notHeldByBank(through: string): bigint {
		const {current, linked, removed} = this.history;
		const holding = linked ? linked.periods.at(-1) : periodWithCurrent(removed);
		const from = current?.source === 'bank' && !current.holdsPending && holding?.from;
		return from ? this.storedPayments().pendingBookedWithin(earliestSentDay({from}), through) : 0n;
	}

	private onDayCounted(): Payment[] {
		if (this.history.current?.holdsPending) return this.payments;
		return this.payments.flatMap((payment) => {
			const day = payment.isPending ? payment.bookedOn : payment.day;
			return day ? {...payment, day} : [];
		});
	}

	private recompute(): this {
		if (this.bank) return this;
		const {row, statementAnchor, stated} = this;
		const anchor = newerBalanceAnchor(
			newestFileAnchor(row && {...row, addedSince: this.addedSince(statementAnchor)}, statementAnchor),
			stated,
		);
		if (!anchor) {
			this.history = {...this.history, current: null};
			return this;
		}
		const source = anchor.source === 'stated' && stated?.removedAt ? 'bank' : anchor.source;
		const holdsPending = source === 'bank' && !periodWithCurrent(this.history.removed)?.isBookedOnly;
		const balance = {day: anchor.date, units: toUnits(anchor.amount)};
		this.history = {...this.history, current: {...balance, source, holdsPending}};
		return this;
	}

	private addedSince(statement: FileAnchor | null): string[] {
		return [...this.fromFiles, ...this.listed]
			.filter(
				([{day, bookedOn = day}, listedAt]) =>
					bookedOn === statement?.date && listedAt > (statement.importedAt ?? ''),
			)
			.map(([{amount}]) => String(amount));
	}

	private store(payments: readonly Payment[], source?: 'file') {
		const stored = payments.map((payment) => ({...payment}));
		this.payments = [...this.payments, ...stored];
		if (source) for (const payment of stored) this.fromFiles.set(payment, instant(this.step));
	}

	private linkedBank(bank: Link): LinkedBank {
		const {booked, available, through, dated = through, balanceOnly, failed} = bank;
		const last = balanceOnly ?? {booked};
		const ofDay = last.booked === undefined || balanceOnly?.dated ? null : formatUnits(units(last.booked));
		return {
			periods: this.ownPeriods(bank),
			ofCurrentDay: ofDay === null ? null : {opening: ofDay, closing: ofDay, kind: 'booked'},
			lastWithPayments:
				balanceOnly && shownOf(bank) !== undefined
					? {day: dated, units: units(shownOf(bank)!), holdsPending: available !== undefined}
					: null,
			broughtBy: (balanceOnly ?? failed) ? 'a sync without payments' : 'the last sync with payments',
			readAt: instant(this.step),
		};
	}

	private ownPeriods({from, through, booked, available, failed, before, dated}: Link) {
		return [
			...(before ? [this.ownPeriod(before, before)] : []),
			...(failed ? [] : [this.ownPeriod({from, through}, {booked, available}, dated)]),
		];
	}

	private ownPeriod({from, through}: {from: string; through: string}, {booked, available}: Balances, day = through) {
		const kind = booked === undefined ? 'available' : 'booked';
		const last = booked ?? available;
		const sent = last === undefined ? null : {day, units: units(last)};
		return {
			from,
			through,
			available: available === undefined ? null : {day, units: units(available)},
			own: sent && ownBalance({from, through}, sent, kind, this.storedPayments()),
		};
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
			if (payment.isPending && day < (payment.bookedOn ?? '9999')) {
				payment.bookedOn = day;
				this.listed.set(payment, instant(this.step));
			}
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

	private storedRows(): StoredPayments[] {
		return this.payments.flatMap((payment) => {
			const {day, amount, isPending, isGone, bookedOn = null} = payment;
			const pending = isPending ? {bookedOn} : null;
			return isGone ? [] : {day, units: units(amount), pending, isFromFile: this.fromFiles.has(payment)};
		});
	}

	private storedPayments() {
		return paymentsOf(this.storedRows());
	}
}

function paidBetween(
	payments: readonly Payment[],
	after: string,
	through: string,
	holds: 'all' | readonly Payment[] = [],
): number {
	return payments
		.filter((payment) => !payment.isPending || holds === 'all' || holds.includes(payment))
		.filter(({day, isGone}) => !isGone && day > after && day <= through)
		.reduce((sum, {amount}) => sum + amount, 0);
}

export function balancesOf(
	history: AccountHistory,
	rows: readonly StoredPayments[],
): (day: string) => (Balance & {isNewest?: true}) | null {
	const payments = paymentsOf(rows);
	const withoutPending = paymentsOf(rows.filter(({pending}) => !pending));
	const stretches = accountStretches(history, payments).sort((one, other) =>
		one.through.localeCompare(other.through),
	);
	const {current} = history;
	return (day) => {
		const counted = stretches.find(({through}) => through >= day);
		if (!counted)
			return (
				current && {
					units: current.units - payments.madeBetween(day, current.day),
					holdsPending: true,
					isNewest: true,
				}
			);
		const {holdsPending, through, units: last} = counted;
		const {madeBetween} = holdsPending ? payments : withoutPending;
		return last === null ? null : {units: last - madeBetween(day, through), holdsPending};
	};
}
