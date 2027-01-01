import type {BankTransactionCategory} from '../categories.js';
import {RECURRING_UPCOMING_DAYS} from '../recurring.js';
import type {TagColor} from '../tags.js';
import type {BankTransactionType} from '../transactions.js';
import {
	ACCOUNTS,
	BRANDS,
	CARD_PAID_EACH_MONTH,
	type ExampleAccountKey,
	type ExampleTag,
	HABITS,
	type Habit,
	INTEREST,
	LATE_BILL,
	MONTHLY,
	MOVED_EACH_MONTH,
	type MonthlyPayment,
	OCCASIONS,
	type Occasion,
	PAID_DAYS_AGO,
	RISEN_BILL,
	SALARY,
	SEASONS,
	TAGS,
	WEEKDAYS,
	inEuros,
} from './ledger.js';

/** One transaction of the example account. Amounts are decimal strings, negative for money out. */
export type ExampleTransaction = {
	account: ExampleAccountKey;
	/** `YYYY-MM-DD`. */
	date: string;
	/** The merchant, or an own transfer's text. */
	name: string;
	type: BankTransactionType;
	/** In euros. */
	amount: string;
	/** What the merchant charged, when that was in another currency. */
	original: {amount: string; currency: string} | null;
	/** `NEEDS_REVIEW` for the transactions left to categorize. Null for an own transfer, which Wisp recognizes. */
	category: BankTransactionCategory | null;
	suggestions: readonly BankTransactionCategory[];
	/** One side of a move between two of the accounts; both sides have the same day and text. */
	ownTransfer: boolean;
	note: string | null;
	tags: readonly string[];
};

/** A merchant of the example account. `domain` is a known brand's website; null for an invented merchant. */
export type ExampleMerchant = {name: string; domain: string | null};

export type ExampleAccount = {
	/** The first day of the month twelve months before the last day's. */
	firstDay: string;
	lastDay: string;
	/** The bank all four accounts are at. It is invented. */
	bankName: string;
	accounts: readonly {
		key: ExampleAccountKey;
		name: string;
		/** The ISO 20022 account type. */
		cashAccountType: string;
		currency: 'EUR';
		/** Before the first day, and after the last. */
		openingBalance: string;
		closingBalance: string;
	}[];
	merchants: readonly ExampleMerchant[];
	tags: readonly {name: string; color: TagColor}[];
	/** Newest first. */
	transactions: readonly ExampleTransaction[];
};

/** A bill of the example account that Upcoming expects after `lastDay`. */
export type ExampleBill = {
	name: string;
	category: BankTransactionCategory;
	/** `YYYY-MM-DD`. */
	date: string;
	/** In euros, positive. */
	amount: string;
	/** The amount differs each time, so `amount` is the usual one. */
	isEstimate: boolean;
};

type Row = Omit<ExampleTransaction, 'amount' | 'original'> & {
	cents: number;
	original: {cents: number; currency: string} | null;
};
type RowInput = Pick<Row, 'account' | 'date' | 'name' | 'type' | 'cents' | 'category'> & {
	original?: {minorUnits: number; currency: string};
	suggestions?: readonly BankTransactionCategory[];
	ownTransfer?: boolean;
	note?: string;
	tags?: readonly ExampleTag[];
};
type Month = {year: number; month: number};
type Transfer = {date: string; from: ExampleAccountKey; to: ExampleAccountKey; text: string; cents: number};

const DAY_MS = 86_400_000;
const WHOLE_MONTHS = 12;
const DAYS_WITH_OWN_ROWS = 2;
const PAYMENTS_IN_ESTIMATE = 6;
const BANK_NAME = 'Tidewell Bank';

/**
 * The example account: one invented person's year of money, ending on `lastDay` (`YYYY-MM-DD`). It holds twelve whole
 * calendar months and the days of `lastDay`'s month so far. What follows the calendar and what keeps its distance from
 * `lastDay` is in `packages/contracts/docs/example-account.md`.
 */
export function exampleAccount(lastDay: string): ExampleAccount {
	const last = monthOf(lastDay);
	const months = Array.from({length: WHOLE_MONTHS + 1}, (_, index) => addMonths(last, index - WHOLE_MONTHS));
	const firstDay = dayInOrLastDay(addMonths(last, -WHOLE_MONTHS), 1);
	const inYear = ({date}: {date: string}) => date >= firstDay && date <= lastDay;

	const purchases = [
		...salaries(months),
		...months.flatMap((month) => monthlyPayments(month)),
		...interest(months),
		...risenBill(months, lastDay),
		...lateBill(months, lastDay),
		...HABITS.flatMap((habit) => habitPurchases(habit, firstDay, lastDay)),
		...PAID_DAYS_AGO.map(({daysAgo, ...payment}) => row({...payment, date: addDays(lastDay, -daysAgo)})),
		...months.slice(0, WHOLE_MONTHS).flatMap((month) => occasions(month)),
	].filter(inYear);
	const transfers = [
		...months.flatMap((month) =>
			MOVED_EACH_MONTH.map(({day, ...move}) => ({...move, date: dayInOrLastDay(month, day)})),
		),
		...months.map((month) => cardPayment(month, purchases)),
		...months.slice(0, WHOLE_MONTHS).flatMap((month) => topUps(month)),
	]
		.filter(inYear)
		.flatMap(bothSides);

	const rows = [...purchases, ...transfers].sort((left, right) => right.date.localeCompare(left.date));
	return {
		firstDay,
		lastDay,
		bankName: BANK_NAME,
		accounts: ACCOUNTS.map(({key, name, cashAccountType, openingCents}) => ({
			key,
			name,
			cashAccountType,
			currency: 'EUR',
			openingBalance: decimal(openingCents),
			closingBalance: decimal(openingCents + total(rows.filter(({account}) => account === key))),
		})),
		merchants: [...new Set(purchases.map(({name}) => name))].map((name) => ({name, domain: BRANDS[name] ?? null})),
		tags: TAGS,
		transactions: rows.map(({cents, original, ...rest}) => ({
			...rest,
			amount: decimal(cents),
			original: original && {amount: decimal(original.cents), currency: original.currency},
		})),
	};
}

/** The bills due in the days Upcoming covers, in its order. Built from the schedule `exampleAccount` pays by. */
export function exampleBills(lastDay: string): ExampleBill[] {
	const until = addDays(lastDay, RECURRING_UPCOMING_DAYS - 1);
	const {transactions} = exampleAccount(lastDay);
	const scheduled: readonly MonthlyPayment[] = [
		...MONTHLY,
		{...RISEN_BILL.payment, day: RISEN_BILL.day, cents: RISEN_BILL.after},
		{...LATE_BILL.payment, day: dayOf(addDays(lastDay, -LATE_BILL.dueDaysAgo))},
	];
	return [0, 1, 2]
		.map((ahead) => addMonths(monthOf(lastDay), ahead))
		.flatMap((month) =>
			scheduled
				.filter(({months}) => !months || months.includes(month.month))
				.map(({name, category, day, cents}) => ({
					name,
					category,
					date: dayInOrLastDay(month, day),
					amount: decimal(-(typeof cents === 'number' ? cents : usualCents(name, transactions))),
					isEstimate: typeof cents !== 'number',
				})),
		)
		.filter(({date}) => date > lastDay && date <= until)
		.sort((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name));
}

function usualCents(name: string, transactions: readonly ExampleTransaction[]): number {
	const recent = transactions
		.filter((transaction) => transaction.name === name)
		.slice(0, PAYMENTS_IN_ESTIMATE)
		.map(({amount}) => Math.round(Number(amount) * 100))
		.sort((left, right) => right - left);
	return Math.round((itemAt(recent, PAYMENTS_IN_ESTIMATE / 2 - 1) + itemAt(recent, PAYMENTS_IN_ESTIMATE / 2)) / 2);
}

function row({original, suggestions = [], ownTransfer = false, note, tags = [], ...rest}: RowInput): Row {
	return {
		...rest,
		original: original ? {cents: original.minorUnits, currency: original.currency} : null,
		suggestions,
		ownTransfer,
		note: note ?? null,
		tags,
	};
}

function salaries(months: readonly Month[]): Row[] {
	const raise = months.findIndex(
		({month}, index) => index > 0 && (SALARY.raiseMonths as readonly number[]).includes(month),
	);
	return months.map((month, index) =>
		row({
			...SALARY.payment,
			date: dayInOrLastDay(month, SALARY.day),
			cents: index < raise ? SALARY.before : SALARY.after,
		}),
	);
}

function interest(months: readonly Month[]): Row[] {
	const [{cents: savedEachMonth}] = MOVED_EACH_MONTH;
	return months.map((month, index) => {
		const saved = openingOf('SAVINGS') + (index + 1) * savedEachMonth;
		const cents = Math.round((saved * INTEREST.yearlyPercent) / 100 / 12);
		return row({...INTEREST.payment, date: dayInOrLastDay(month, INTEREST.day), cents});
	});
}

function monthlyPayments(month: Month): Row[] {
	return MONTHLY.filter(({months}) => !months || months.includes(month.month)).map(({day, cents, ...payment}) =>
		row({...payment, date: dayInOrLastDay(month, day), cents: monthCents(cents, month)}),
	);
}

function monthCents(cents: MonthlyPayment['cents'], {month}: Month): number {
	return typeof cents === 'number' ? cents : itemAt(cents, month - 1);
}

function risenBill(months: readonly Month[], lastDay: string): Row[] {
	const dates = months.map((month) => dayInOrLastDay(month, RISEN_BILL.day)).filter((date) => date <= lastDay);
	return dates.map((date, index) =>
		row({...RISEN_BILL.payment, date, cents: index === dates.length - 1 ? RISEN_BILL.after : RISEN_BILL.before}),
	);
}

function lateBill(months: readonly Month[], lastDay: string): Row[] {
	const due = addDays(lastDay, -LATE_BILL.dueDaysAgo);
	return months
		.map((month) => dayInOrLastDay(month, dayOf(due)))
		.filter((date) => date.slice(0, 7) < due.slice(0, 7))
		.map((date) => row({...LATE_BILL.payment, date}));
}

function habitPurchases(habit: Habit, firstDay: string, lastDay: string): Row[] {
	const {names, category, account, weekday, cycle, weeksBackInCycle, original} = habit;
	const weekdayIndex = WEEKDAYS.indexOf(weekday);
	const newest = addDays(lastDay, -((weekdayOf(lastDay) - weekdayIndex + 7) % 7));
	const rows: Row[] = [];
	for (let week = 0; ; week++) {
		const date = addDays(newest, -7 * week);
		if (date < firstDay) return rows;
		if (!weeksBackInCycle.includes(week % cycle) || date > addDays(lastDay, -DAYS_WITH_OWN_ROWS)) continue;
		const key = `${names[0]}:${weekdayIndex}:${week}`;
		const price = habitPrice(habit, monthOf(date), key);
		rows.push(
			row({
				name: itemAt(names, rows.length % names.length),
				category,
				account,
				type: 'CARD_PAYMENT',
				date,
				cents: -(original ? inEuros(price, original) : price),
				...(original && {original: {minorUnits: -price, currency: original}}),
			}),
		);
	}
}

function habitPrice({price, seasonal}: Habit, {month}: Month, key: string): number {
	if (!('from' in price)) return itemAt(price, Math.floor(fractionFromKey(key) * price.length));
	const {from, to, step} = price;
	const usual = from + fractionFromKey(key) * (to - from);
	const steps = Math.round((usual * (seasonal ? itemAt(SEASONS, month - 1) : 1) - from) / step);
	return from + steps * step;
}

function occasions(month: Month): Row[] {
	return OCCASIONS.filter((occasion) => occasion.month === month.month).flatMap((occasion) =>
		occasion.payments.map(({daysFromStart, ...payment}) =>
			row({
				...payment,
				date: addDays(firstDayOf(occasion, month), daysFromStart),
				...(occasion.tag && {tags: [occasion.tag]}),
			}),
		),
	);
}

function topUps(month: Month): Transfer[] {
	return OCCASIONS.filter((occasion) => occasion.month === month.month).flatMap((occasion) =>
		occasion.topUp
			? [
					{
						date: addDays(firstDayOf(occasion, month), occasion.topUp.daysFromStart),
						from: 'EVERYDAY' as const,
						to: 'TRAVEL_CARD' as const,
						text: 'Travel card top-up',
						cents: occasion.topUp.cents,
					},
				]
			: [],
	);
}

function firstDayOf({starts}: Occasion, month: Month): string {
	if ('day' in starts) return dayInOrLastDay(month, starts.day);
	const day = dayInOrLastDay(month, starts.firstFridayFrom);
	return addDays(day, (WEEKDAYS.indexOf('FRIDAY') - weekdayOf(day) + 7) % 7);
}

function cardPayment(month: Month, purchases: readonly Row[]): Transfer {
	const previous = dayInOrLastDay(addMonths(month, -1), 1).slice(0, 7);
	const spent = purchases.filter(({account, date}) => account === 'CREDIT_CARD' && date.startsWith(previous));
	const owed = spent.length > 0 ? total(spent) : openingOf('CREDIT_CARD');
	return {...CARD_PAID_EACH_MONTH, date: dayInOrLastDay(month, CARD_PAID_EACH_MONTH.day), cents: -owed};
}

function openingOf(account: ExampleAccountKey): number {
	return ACCOUNTS.find(({key}) => key === account)!.openingCents;
}

function bothSides({date, from, to, text, cents}: Transfer): Row[] {
	const side = (account: ExampleAccountKey, amount: number) =>
		row({account, date, name: text, type: 'TRANSFER', cents: amount, category: null, ownTransfer: true});
	return [side(from, -cents), side(to, cents)];
}

function total(rows: readonly Row[]): number {
	return rows.reduce((sum, {cents}) => sum + cents, 0);
}

function itemAt<Item>(items: readonly Item[], index: number): Item {
	return items.find((_, position) => position === index)!;
}

function decimal(cents: number): string {
	return (cents / 100).toFixed(2);
}

function fractionFromKey(key: string): number {
	let hash = 0x811c9dc5;
	for (const character of key) hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193);
	hash ^= hash >>> 15;
	hash = Math.imul(hash, 0x85ebca6b);
	return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

function utc(date: string): Date {
	return new Date(`${date}T00:00:00.000Z`);
}

function addDays(date: string, days: number): string {
	return new Date(utc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function weekdayOf(date: string): number {
	return utc(date).getUTCDay();
}

function monthOf(date: string): Month {
	return {year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7))};
}

function dayOf(date: string): number {
	return Number(date.slice(8, 10));
}

function addMonths({year, month}: Month, months: number): Month {
	const index = year * 12 + month - 1 + months;
	return {year: Math.floor(index / 12), month: (index % 12) + 1};
}

function dayInOrLastDay({year, month}: Month, day: number): string {
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return new Date(Date.UTC(year, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
}
