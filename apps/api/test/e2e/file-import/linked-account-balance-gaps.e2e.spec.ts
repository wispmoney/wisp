import type {BankBalanceTrend, TestBankTransactionInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {joinCandidates, requestJoin} from '../../utils/account-join';
import {addBankAccount, balanceFields} from '../../utils/bank-import-data';
import {exampleStatement} from '../../utils/bank-import-files';
import {bankRow} from '../../utils/bank-rows';
import {importFile, importFiles} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {BALANCE_TREND} from '../../utils/report-utils';

enableFileImportE2e();

const BEFORE = exampleStatement([{amount: '-100.00', bookingDate: '2024-12-15', reference: 'R-1'}], {
	opening: '1000.00',
	openingDate: '2024-12-01',
	closing: '900.00',
	closingDate: '2024-12-31',
});
const AFTER = exampleStatement([{amount: '50.00', bookingDate: '2025-03-10', reference: 'R-2'}], {
	opening: '2400.00',
	openingDate: '2025-03-01',
	closing: '2450.00',
	closingDate: '2025-05-31',
});
const THROUGH_SYNC = exampleStatement(
	[
		{amount: '50.00', bookingDate: '2025-10-31', reference: 'R-3'},
		{amount: '50.00', bookingDate: '2025-03-10', reference: 'R-2'},
	],
	{opening: '2400.00', openingDate: '2025-03-01', closing: '2500.00', closingDate: '2025-10-31'},
);
const MONTH_ENDS = ['2024-12-31', '2025-01-31', '2025-02-28', '2025-03-31', '2025-05-31', '2025-08-31', '2025-10-31'];

describe('Balances around a gap in the statements of a linked account', () => {
	jest.setTimeout(60_000);

	const linkBank = (
		agent: TestAgent,
		syncCoveredFrom: string,
		{balance = '2500.00', transactions = [bankRow('2025-10-31', '50.00')]}: LinkedAccount = {},
	) =>
		addBankAccount(
			agent,
			{iban: EXAMPLE_IBAN, balance, syncCoveredFrom, syncCoveredThrough: '2025-10-31', transactions},
			{syncedAt: '2025-10-31T12:00:00Z', bankName: 'ABN AMRO'},
		);
	type LinkedAccount = {balance?: string; transactions?: TestBankTransactionInput[]};

	async function balances(agent: TestAgent) {
		const {body} = await agent
			.get(BALANCE_TREND)
			.query({interval: 'month', from: '2024-12-01', to: '2025-10-31', asOf: '2026-10-18'})
			.expect(200);
		const {periods} = body as BankBalanceTrend;
		return MONTH_ENDS.map((day) => periods.find(({end}) => end === day)?.total);
	}

	it('keeps the balances from before the bank’s days when an imported account joins a linked one and when the connection is removed again', async () => {
		const {agent} = await createOwner();
		await importFiles(agent, [BEFORE, AFTER]).expect(201);
		const expected = ['900.00', null, null, '2450.00', '2450.00', '2450.00', '2500.00'];
		expect(await balances(agent)).toEqual([...expected.slice(0, 3), ...MONTH_ENDS.slice(3).map(() => undefined)]);
		const linked = await linkBank(agent, '2025-06-01');
		const [{importedAccountId, syncedAccountId}] = await joinCandidates(agent);
		await requestJoin(agent, {
			join: [{importedAccountId, syncedAccountId}],
		}).expect(204);

		expect(await balances(agent)).toEqual(expected);
		expect(await balanceFields(linked.id)).toMatchObject({currentBalanceAmount: '2500.00000000'});

		await agent.delete(`/bank-connections/${linked.connectionId}`).send({keepAccounts: true}).expect(204);

		expect(await balances(agent)).toEqual(expected);
	});

	it.each([
		{
			name: 'days between the last statement and the bank’s first one, whose balances disagree',
			coveredFrom: '2025-09-01',
			balance: '3000.00',
			files: [BEFORE, AFTER],
			expected: ['900.00', null, null, '2450.00', '2450.00', null, '3000.00'],
		},
		{
			name: 'a last statement that ends on a day the bank covers',
			coveredFrom: '2025-06-01',
			balance: '2600.00',
			files: [BEFORE, THROUGH_SYNC],
			expected: ['900.00', null, null, '2550.00', '2550.00', '2550.00', '2600.00'],
		},
	])(
		'shows a statement’s own balance before a gap for files imported into a linked account, with $name',
		async ({coveredFrom, balance, files, expected}) => {
			for (const uploads of [[files], files.map((file) => [file])]) {
				const {agent} = await createOwner();
				const linked = await linkBank(agent, coveredFrom, {balance});
				for (const upload of uploads) await importFiles(agent, upload).expect(201);

				expect(await balances(agent)).toEqual(expected);
				expect(await balanceFields(linked.id)).toMatchObject({currentBalanceAmount: `${balance}000000`});
			}
		},
	);

	it('hides nothing between a statement and the bank’s days when their balances agree', async () => {
		const {agent} = await createOwner();
		await linkBank(agent, '2025-09-01');

		await importFile(agent, AFTER);

		expect(await balances(agent)).toEqual([
			undefined,
			undefined,
			undefined,
			'2450.00',
			'2450.00',
			'2450.00',
			'2500.00',
		]);
	});
});
