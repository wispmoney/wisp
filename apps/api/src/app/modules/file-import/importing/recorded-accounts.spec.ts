import {GroupAccount, joinLastDays, recordedAccounts} from './recorded-accounts';

const group = (fields: Partial<GroupAccount> & Pick<GroupAccount, 'bankAccountId'>): GroupAccount => ({
	created: false,
	isLinked: false,
	closingBalances: [],
	fileDays: [],
	lastDay: null,
	...fields,
});

const closing = (date: string, amount: string) => ({
	date,
	amount,
	from: '2026-03-01',
	firstPayment: null,
	opening: null,
});

describe('recordedAccounts', () => {
	it('records an account two groups of a drop reach once, with every closing balance either states, the days of each file and the last day', () => {
		expect(
			recordedAccounts([
				group({
					bankAccountId: 'file-a',
					created: true,
					closingBalances: [closing('2026-03-04', '10.00')],
					fileDays: [{from: '2026-03-20', to: '2026-03-30'}],
					lastDay: '2026-03-30',
				}),
				group({
					bankAccountId: 'synced-b',
					isLinked: true,
					closingBalances: [closing('2026-03-09', '7.00')],
					fileDays: [{from: '2026-03-09', to: '2026-03-09'}],
					lastDay: '2026-03-09',
				}),
				group({
					bankAccountId: 'file-a',
					closingBalances: [closing('2026-03-31', '25.50')],
					fileDays: [{from: '2026-03-01', to: '2026-03-12'}],
					lastDay: '2026-03-12',
				}),
				group({bankAccountId: 'file-c', closingBalances: [closing('2026-03-31', '1.00')]}),
				group({bankAccountId: 'file-c', closingBalances: [closing('2026-03-31', '2.00')]}),
				group({bankAccountId: 'file-c', closingBalances: [closing('2026-03-02', '3.00')]}),
			]),
		).toEqual({
			bankAccountIds: ['file-a', 'synced-b', 'file-c'],
			createdBankAccountIds: ['file-a'],
			closingBalances: [
				{bankAccountId: 'file-c', ...closing('2026-03-02', '3.00')},
				{bankAccountId: 'file-c', ...closing('2026-03-31', '2.00')},
				{bankAccountId: 'file-c', ...closing('2026-03-31', '1.00')},
				{bankAccountId: 'file-a', ...closing('2026-03-31', '25.50')},
				{bankAccountId: 'synced-b', ...closing('2026-03-09', '7.00'), onlyPastDays: true},
				{bankAccountId: 'file-a', ...closing('2026-03-04', '10.00')},
			],
			accountLastDays: [
				{
					bankAccountId: 'file-a',
					date: '2026-03-30',
					files: [
						{from: '2026-03-20', to: '2026-03-30'},
						{from: '2026-03-01', to: '2026-03-12'},
					],
				},
				{bankAccountId: 'synced-b', date: '2026-03-09', files: [{from: '2026-03-09', to: '2026-03-09'}]},
			],
		});
	});
});

describe('joinLastDays', () => {
	it('keeps the pending payments every entry of an account lists', () => {
		const [march, april] = [
			{transactionId: 'one', bookedOn: '2026-03-02'},
			{transactionId: 'two', bookedOn: '2026-04-02'},
		];

		expect(
			joinLastDays([
				{bankAccountId: 'file-a', date: '2026-03-30', pending: [march]},
				{bankAccountId: 'file-b', date: '2026-03-30'},
				{bankAccountId: 'file-a', date: '2026-04-30', pending: [april]},
			]),
		).toEqual([
			{bankAccountId: 'file-a', date: '2026-04-30', pending: [march, april]},
			{bankAccountId: 'file-b', date: '2026-03-30'},
		]);
	});
});
