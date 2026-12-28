import {enableFileImportE2e} from '../../setup/e2e.setup';
import type {BankDays} from '../../utils/account-join';
import {type Expected, type Source, balancesInEveryOrder, bank, file, statement} from '../../utils/balance-orders';

enableFileImportE2e();

describe('Balances of an account whose bank was removed', () => {
	jest.setTimeout(120_000);

	const keptBank = (
		balance: string,
		later: Pick<BankDays, 'booked' | 'reportedOn' | 'linkedAgain' | 'laterBalance'> = {},
	) =>
		bank({
			balance,
			covers: ['2025-06-01', '2025-09-30'],
			rows: [
				['2025-06-10', '50.00'],
				['2025-09-30', '50.00'],
			],
			removed: true,
			...later,
		});
	const KEPT_BANK = keptBank('900.00');
	const KEPT_BANK_LINKED_AGAIN = keptBank('900.00', {
		linkedAgain: {
			balance: '1000.00',
			covers: ['2025-09-01', '2025-10-31'],
			rows: [
				['2025-09-30', '50.00'],
				['2025-10-20', '100.00'],
			],
		},
	});
	const linkedInNovember = (balance: string): BankDays => ({
		balance,
		covers: ['2025-11-01', '2025-11-30'],
		rows: [['2025-11-20', '100.00']],
	});
	const UNTIL_JUNE = statement(['2025-01-01', '700.00'], ['2025-05-31', '800.00'], [['2025-05-10', '100.00']]);
	const OCTOBER = statement(['2025-10-01', '900.00'], ['2025-10-31', '950.00'], [['2025-10-10', '50.00']]);
	const NOVEMBER = statement(['2025-11-01', '2400.00'], ['2025-11-30', '2500.00'], [['2025-11-10', '100.00']]);
	const afterTwoDays = (opens: string) =>
		statement(
			['2025-10-03', opens],
			['2025-10-31', opens === '900.00' ? '950.00' : '930.00'],
			[['2025-10-10', '50.00']],
		);
	const BOOKED_DAYS = {'2025-06-15': '850.00', '2025-09-20': '850.00', '2025-09-30': '900.00'};

	it.each<{name: string; sources: Source[]; entered?: string; today: string; expected: Expected}>([
		{
			name: 'a removed bank whose account was kept, and a statement after a gap',
			sources: [KEPT_BANK, NOVEMBER],
			today: '2500.00',
			expected: {
				'2025-06-15': '850.00',
				'2025-09-30': '900.00',
				'2025-10-15': null,
				'2025-11-05': '2400.00',
				'2025-11-10': '2500.00',
			},
		},
		{
			name: 'a removed bank whose account was kept, between two statements',
			sources: [UNTIL_JUNE, KEPT_BANK, NOVEMBER],
			today: '2500.00',
			expected: {
				'2025-05-31': '800.00',
				'2025-06-09': '800.00',
				'2025-06-15': '850.00',
				'2025-09-30': '900.00',
				'2025-10-15': null,
				'2025-11-05': '2400.00',
			},
		},
		{
			name: 'a removed bank whose account was kept, and a statement that opens at its last balance',
			sources: [
				KEPT_BANK,
				statement(['2025-11-01', '900.00'], ['2025-11-30', '1000.00'], [['2025-11-10', '100.00']]),
			],
			today: '1000.00',
			expected: {'2025-06-15': '850.00', '2025-10-15': '900.00', '2025-11-05': '900.00', '2025-11-10': '1000.00'},
		},
		...['1900.00', '880.00'].map((balance) => ({
			name: `a removed bank that reported ${balance} where the next day’s statement opens at 900.00`,
			sources: [keptBank(balance), OCTOBER],
			today: '950.00',
			expected: {'2025-06-15': '850.00', '2025-09-30': '900.00', '2025-10-05': '900.00', '2025-10-10': '950.00'},
		})),
		{
			name: 'a removed bank whose balance is from before its synced days, and a statement after a gap',
			sources: [keptBank('900.00', {reportedOn: '2025-05-10'}), NOVEMBER],
			today: '2500.00',
			expected: {
				'2025-06-15': null,
				'2025-09-30': null,
				'2025-10-15': null,
				'2025-11-05': '2400.00',
				'2025-11-10': '2500.00',
			},
		},
		{
			name: 'a removed bank whose last sync brought only a balance, and a statement after a gap',
			sources: [keptBank('900.00', {laterBalance: {on: '2025-10-03', amount: '880.00'}}), NOVEMBER],
			today: '2500.00',
			expected: {...BOOKED_DAYS, '2025-10-03': '880.00', '2025-10-15': null, '2025-11-05': '2400.00'},
		},
		{
			name: 'a bank removed after a break in its syncs, and a statement after another gap',
			sources: [
				bank({
					balance: '1580.00',
					booked: '1600.00',
					syncedBefore: {on: '2025-06-30', booked: '900.00'},
					covers: ['2025-08-01', '2025-09-30'],
					rows: [
						['2025-06-10', '50.00'],
						['2025-09-20', '100.00'],
					],
					removed: true,
				}),
				NOVEMBER,
			],
			today: '2500.00',
			expected: {
				'2025-06-10': '900.00',
				'2025-06-30': '900.00',
				'2025-07-15': null,
				'2025-08-05': '1500.00',
				'2025-09-30': '1600.00',
				'2025-10-15': null,
				'2025-11-05': '2400.00',
			},
		},
		{
			name: 'a removed bank linked again from a day it had synced, and joined',
			sources: [KEPT_BANK_LINKED_AGAIN],
			today: '1000.00',
			expected: {'2025-06-15': '850.00', '2025-09-15': '850.00', '2025-10-05': '900.00'},
		},
		{
			name: 'a removed bank linked again a month later without a payment missing, and joined',
			sources: [keptBank('900.00', {linkedAgain: linkedInNovember('1000.00')})],
			today: '1000.00',
			expected: {'2025-06-15': '850.00', '2025-10-15': '900.00', '2025-11-05': '900.00', '2025-11-25': '1000.00'},
		},
		{
			name: 'a removed bank linked again a month later with payments missing, and joined',
			sources: [keptBank('900.00', {linkedAgain: linkedInNovember('1700.00')})],
			today: '1700.00',
			expected: {'2025-06-15': '850.00', '2025-09-30': '900.00', '2025-10-15': null, '2025-11-05': '1600.00'},
		},
		{
			name: 'a removed bank linked again a month later with payments missing, joined, and the statement of that month',
			sources: [
				keptBank('900.00', {linkedAgain: linkedInNovember('1700.00')}),
				statement(['2025-10-01', '900.00'], ['2025-10-31', '1600.00'], [['2025-10-10', '700.00']]),
			],
			today: '1700.00',
			expected: {
				'2025-06-15': '850.00',
				'2025-10-05': '900.00',
				'2025-10-15': '1600.00',
				'2025-11-05': '1600.00',
			},
		},
		{
			name: 'a removed bank linked again a month later with payments missing, joined and removed again, and a statement after another gap',
			sources: [
				keptBank('900.00', {linkedAgain: {...linkedInNovember('1700.00'), removed: true}}),
				statement(['2026-01-01', '5000.00'], ['2026-01-31', '5100.00'], [['2026-01-10', '100.00']]),
			],
			today: '5100.00',
			expected: {
				'2025-06-15': '850.00',
				'2025-10-15': null,
				'2025-11-05': '1600.00',
				'2025-11-30': '1700.00',
				'2025-12-15': null,
				'2026-01-05': '5000.00',
			},
		},
		{
			name: 'a removed bank linked again and joined, and a statement of the time before that agrees',
			sources: [UNTIL_JUNE, KEPT_BANK_LINKED_AGAIN],
			today: '1000.00',
			expected: {'2025-05-31': '800.00', '2025-06-15': '850.00', '2025-09-15': '850.00', '2025-10-05': '900.00'},
		},
		...['880.00', '1900.00'].flatMap((balance) => [
			{
				name: `a removed bank that reported ${balance} with 900.00 booked, and a statement that opens at 900.00 two days later`,
				sources: [keptBank(balance, {booked: '900.00'}), afterTwoDays('900.00')],
				today: '950.00',
				expected: {...BOOKED_DAYS, '2025-10-01': '900.00', '2025-10-05': '900.00', '2025-10-10': '950.00'},
			},
			{
				name: `a removed bank that reported ${balance} with 900.00 booked, and a statement that opens at 880.00 two days later`,
				sources: [keptBank(balance, {booked: '900.00'}), afterTwoDays('880.00')],
				today: '930.00',
				expected: {...BOOKED_DAYS, '2025-10-01': null, '2025-10-02': null, '2025-10-05': '880.00'},
			},
			{
				name: `a removed bank that reported ${balance} with 900.00 booked, a file of a later payment, and a balance entered after it`,
				sources: [keptBank(balance, {booked: '900.00'}), file({rows: [['2025-11-15', '-10.00']]})],
				entered: '700.00',
				today: '700.00',
				expected: {...BOOKED_DAYS, '2025-10-01': '710.00', '2025-11-10': '710.00', '2025-11-15': '700.00'},
			},
		]),
		{
			name: 'a removed bank that reported 880.00 with 900.00 booked, a statement that opens at 880.00 two days later, and its closing balance entered after it',
			sources: [keptBank('880.00', {booked: '900.00'}), afterTwoDays('880.00')],
			entered: '930.00',
			today: '930.00',
			expected: {...BOOKED_DAYS, '2025-10-01': null, '2025-10-02': null, '2025-10-05': '880.00'},
		},
		{
			name: 'a removed bank that reported 1900.00 with 900.00 booked, and a statement that overlaps its first days',
			sources: [
				keptBank('1900.00', {booked: '900.00'}),
				statement(['2025-05-01', '800.00'], ['2025-06-15', '850.00'], [['2025-06-10', '50.00']]),
			],
			today: '1900.00',
			expected: {
				'2025-06-05': '1800.00',
				'2025-06-15': '1850.00',
				'2025-09-20': '1850.00',
				'2025-09-30': '1900.00',
			},
		},
		{
			name: 'a removed bank that reported only an available 880.00, and a statement that opens at 900.00 two days later',
			sources: [keptBank('880.00'), afterTwoDays('900.00')],
			today: '950.00',
			expected: {
				'2025-06-15': '830.00',
				'2025-09-20': '830.00',
				'2025-09-30': '880.00',
				'2025-10-01': null,
				'2025-10-02': null,
				'2025-10-05': '900.00',
			},
		},
	])(
		'has the same balances, today’s too, in whatever order and uploads they come, for $name',
		async ({sources, entered, today, expected}) => {
			const found = await balancesInEveryOrder(sources, Object.keys(expected), entered);

			expect(found).toEqual(found.map(({order}) => ({order, today: Number(today), balances: expected})));
		},
	);
});
