import {
	type ExampleAccount,
	type ExampleBill,
	type ExampleTransaction,
	RECURRING_UPCOMING_DAYS,
	exampleAccount,
	exampleBills,
} from '@wisp/contracts';

import {addDays, daysBetween} from '@core/time/days';
import {getBankTransactionMerchantKey} from '@modules/banking/categorization/bank-transaction-merchant-key';
import {
	type DetectedRecurringSeries,
	type RecurringCandidate,
	detectRecurringSeries,
	expectedDatesBetween,
} from '@modules/banking/recurring/recurring-series-detection';
import {isOrdinaryRetailExpense} from '@modules/banking/recurring/recurring-series-eligibility';

const LAST_DAYS = [
	...Array.from({length: 37}, (_, index) => addDays('2027-03-01', index * 10)),
	'2027-04-30',
	'2027-08-31',
	'2027-12-31',
	'2028-01-31',
	'2028-02-29',
	'2028-03-31',
];

type Day = {lastDay: string; example: ExampleAccount};
const DAYS: Day[] = LAST_DAYS.map((lastDay) => ({lastDay, example: exampleAccount(lastDay)}));

const cents = (amount: string) => Math.round(Number(amount) * 100);
const sum = (rows: readonly ExampleTransaction[]) => rows.reduce((total, {amount}) => total + cents(amount), 0);
const counted = ({transactions}: ExampleAccount) => transactions.filter(({ownTransfer}) => !ownTransfer);
const isIncome = ({amount, category}: ExampleTransaction) => !amount.startsWith('-') && category !== 'REFUND';
const inMonths = (...months: number[]) => {
	return ({date}: ExampleTransaction) => months.includes(Number(date.slice(5, 7)));
};

function failingDays(holds: (day: Day) => boolean): string[] {
	return DAYS.filter((day) => !holds(day)).map(({lastDay}) => lastDay);
}

function wholeMonths({lastDay, example}: Day): ExampleTransaction[][] {
	const months = new Map<string, ExampleTransaction[]>();
	for (const row of counted(example)) {
		const month = row.date.slice(0, 7);
		if (month === lastDay.slice(0, 7)) continue;
		months.set(month, [...(months.get(month) ?? []), row]);
	}
	return [...months.values()];
}

function recurringSeries({lastDay, example}: Day): DetectedRecurringSeries[] {
	const candidates = counted(example)
		.filter(({category}) => category !== 'REFUND')
		.map((row, index): RecurringCandidate => ({
			id: String(index),
			bankAccountId: row.account,
			date: row.date,
			merchantKey: getBankTransactionMerchantKey({
				counterpartyName: row.name,
				creditDebitIndicator: row.amount.startsWith('-') ? 'DBIT' : 'CRDT',
			})!,
			currency: 'EUR',
			amountCents: BigInt(Math.abs(cents(row.amount))),
			baseAmountCents: BigInt(Math.abs(cents(row.amount))),
			name: row.name,
			category: row.category,
		}));
	const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
	return detectRecurringSeries(candidates, lastDay).filter((series) => !isOrdinaryRetailExpense(series, byId));
}

function billsInUpcoming(day: Day): ExampleBill[] {
	const until = addDays(day.lastDay, RECURRING_UPCOMING_DAYS - 1);
	return recurringSeries(day)
		.filter(({direction}) => direction === 'EXPENSE')
		.flatMap((series) =>
			expectedDatesBetween(series, day.lastDay, until).map((date) => ({
				name: series.name,
				category: series.category!,
				date,
				amount: series.typicalAmount,
				isEstimate: series.amountKind === 'VARIABLE',
			})),
		)
		.sort((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name));
}

describe('exampleBills', () => {
	it('gives the bills recurring detection expects in the next 30 days, by date and then by name', () => {
		for (const day of DAYS)
			expect([day.lastDay, exampleBills(day.lastDay)]).toEqual([day.lastDay, billsInUpcoming(day)]);
	});
});

describe('exampleAccount', () => {
	it('starts twelve whole months before the last day’s month and never passes the last day', () => {
		const [first] = DAYS;
		expect(first.example.firstDay).toBe('2026-03-01');
		expect(
			failingDays(({lastDay, example: {firstDay, transactions}}) =>
				transactions.every(({date}) => date >= firstDay && date <= lastDay),
			),
		).toEqual([]);
	});

	it('has payments on the last day and the day before', () => {
		expect(
			failingDays(({lastDay, example: {transactions}}) =>
				[0, 1].every((days) => transactions.some(({date}) => daysBetween(date, lastDay) === days)),
			),
		).toEqual([]);
	});

	it('has money left over in every whole month', () => {
		expect(
			failingDays((day) => {
				const months = wholeMonths(day);
				return months.length === 12 && months.every((rows) => sum(rows) > 0);
			}),
		).toEqual([]);
	});

	it('spends most in summer and least in autumn', () => {
		expect(
			failingDays((day) => {
				const spending = wholeMonths(day)
					.flat()
					.filter((row) => !isIncome(row));
				const [winter, spring, summer, autumn] = [
					[12, 1, 2],
					[3, 4, 5],
					[6, 7, 8],
					[9, 10, 11],
				].map((months) => -sum(spending.filter(inMonths(...months))));
				return summer > Math.max(winter, spring, autumn) && autumn < Math.min(winter, spring, summer);
			}),
		).toEqual([]);
	});

	it('raises the salary once, in spring', () => {
		expect(
			failingDays(({example}) => {
				const salaries = example.transactions
					.filter(({type}) => type === 'SALARY')
					.sort((left, right) => left.date.localeCompare(right.date));
				const raises = salaries.filter(
					({amount}, index) => index > 0 && cents(amount) !== cents(salaries[index - 1].amount),
				);
				return (
					raises.length === 1 &&
					inMonths(3, 4, 5)(raises[0]) &&
					cents(raises[0].amount) > cents(salaries[0].amount)
				);
			}),
		).toEqual([]);
	});

	it('has one late bill, one risen price and nothing recurring that stopped', () => {
		expect(
			failingDays((day) => {
				const series = recurringSeries(day);
				const risen = series.filter(({priceChange}) => priceChange !== null);
				return (
					series.filter(({flags}) => flags.includes('LATE')).length === 1 &&
					risen.length === 1 &&
					risen[0].direction === 'EXPENSE' &&
					series.every(({status}) => status === 'ACTIVE')
				);
			}),
		).toEqual([]);
	});

	it('has three transactions to categorize and one refund', () => {
		expect(
			failingDays(
				({example: {transactions}}) =>
					transactions.filter(({category}) => category === 'NEEDS_REVIEW').length === 3 &&
					transactions.filter(({category}) => category === 'REFUND').length === 1,
			),
		).toEqual([]);
	});

	it('never overdraws an account that holds money', () => {
		expect(
			failingDays(({example}) =>
				example.accounts
					.filter(({key}) => key !== 'CREDIT_CARD')
					.every(({key, openingBalance}) => {
						let balance = cents(openingBalance);
						return example.transactions
							.filter(({account}) => account === key)
							.sort(
								(left, right) =>
									left.date.localeCompare(right.date) || cents(right.amount) - cents(left.amount),
							)
							.every(({amount}) => (balance += cents(amount)) >= 0);
					}),
			),
		).toEqual([]);
	});

	it('names every merchant it pays or is paid by', () => {
		expect(
			failingDays(({example}) => {
				const merchants = new Set(example.merchants.map(({name}) => name));
				return counted(example).every(({name}) => merchants.has(name));
			}),
		).toEqual([]);
	});

	it('calls itself nothing but the example account and holds no account number', () => {
		const {example} = DAYS[0];
		const text = [example.bankName, ...example.transactions.flatMap(({name, note, tags}) => [name, note, ...tags])];
		expect(text.filter((each) => /household|\b[A-Z]{2}\d{2}[A-Z0-9]{10,}/i.test(each ?? ''))).toEqual([]);
	});
});
