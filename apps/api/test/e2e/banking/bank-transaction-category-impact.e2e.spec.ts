import {randomUUID} from 'node:crypto';
import {DataSource} from 'typeorm';

import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
} from '@modules/banking/categorization/categorization-queue.constants';

import {EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {getApp} from '../../setup/e2e.setup';
import {expectValidationMessage} from '../../utils/auth-utils';
import {bankRow, named} from '../../utils/bank-rows';
import {followUps} from '../../utils/follow-ups';
import {runJob} from '../../utils/job-utils';
import {categoryState, storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

const EXAMPLE_PAYEE = {description: 'Transfer to ALEX-SAM EXAMPLE'};
const EXAMPLE_CAFE = named('Example Cafe');

const OWNER_ROWS = {
	corrected: bankRow('2026-09-10', '-10.00', EXAMPLE_PAYEE),
	pendingSibling: bankRow('2026-09-11', '-9.00', {
		...EXAMPLE_PAYEE,
		bookingDate: null,
		transactionDate: '2026-09-11',
		pending: true,
	}),
	aiSibling: bankRow('2026-09-08', '-11.00', {
		description: 'Example payment',
		counterpartyName: 'Alex-Sam Exämple',
	}),
	differentPerson: bankRow('2026-09-08', '-21.00', {description: 'Transfer to ALEX-JO EXAMPLE'}),
	shortenedName: bankRow('2026-09-08', '-22.00', {counterpartyName: 'Alex Example'}),
	historySibling: bankRow('2026-09-09', '-12.00', {
		...EXAMPLE_PAYEE,
		category: 'EATING_OUT',
		categorySource: 'HISTORY',
	}),
	failedSibling: bankRow('2026-09-07', '-13.00', {
		...EXAMPLE_PAYEE,
		category: null,
		categoryStatus: 'FAILED',
	}),
	manual: bankRow('2026-09-06', '-14.00', {...EXAMPLE_PAYEE, category: 'TRAVEL', categorySource: 'MANUAL'}),
	alreadyApplied: bankRow('2026-09-05', '-15.00', {
		...EXAMPLE_PAYEE,
		category: 'TRAVEL',
		categorySource: 'HISTORY',
	}),
	aiSameCategory: bankRow('2026-09-05', '-23.00', {...EXAMPLE_PAYEE, category: 'TRAVEL'}),
	processing: bankRow('2026-09-04', '-16.00', {...EXAMPLE_PAYEE, categoryStatus: 'PROCESSING'}),
	ownTransfer: bankRow('2026-09-03', '-17.00', {...EXAMPLE_PAYEE, counterpartyIban: EXAMPLE_IBAN}),
	exchange: bankRow('2026-09-02', '-18.00', {...EXAMPLE_PAYEE, bankTransactionDescription: 'Exchange'}),
	income: bankRow('2026-09-01', '19.00', EXAMPLE_PAYEE),
	cafeCorrected: bankRow('2026-09-10', '-3.00', EXAMPLE_CAFE),
	cafeSibling: bankRow('2026-09-09', '-4.00', EXAMPLE_CAFE),
};

async function seed() {
	const exchangedCredit = bankRow('2026-09-02', '15.50', {category: null, bankTransactionDescription: 'Exchange'});
	const {id: ownerId, agent} = await createOwner();
	const {ids} = await storeNamedRows(agent, OWNER_ROWS, {}, [
		{iban: EXAMPLE_IBAN},
		{currency: 'GBP', transactions: [exchangedCredit]},
	]);
	const other = await createOwner();
	const {ids: otherIds} = await storeNamedRows(other.agent, {
		otherOwner: bankRow('2026-09-08', '-20.00', EXAMPLE_PAYEE),
	});
	const rows = {...ids, ...otherIds};
	const reload = (name: keyof typeof rows) => storedRow(rows[name]);
	expect(await reload('ownTransfer')).toMatchObject({ownTransferEvidence: 'IBAN'});
	expect(await reload('exchange')).toMatchObject({financialEventType: 'CURRENCY_EXCHANGE'});
	expect((await reload('otherOwner')).merchantKey).toBe((await reload('corrected')).merchantKey);
	const impactPath = (name: keyof typeof rows, category: string) =>
		`/bank-transactions/${rows[name]}/category-impact?category=${category}`;
	return {ownerId, ownerAgent: agent, otherAgent: other.agent, rows, reload, impactPath};
}

describe('Bank transaction category impact', () => {
	it('stores canonical full-name merchant keys without changing other transaction fields', async () => {
		const {rows} = await seed();
		const ds = getApp().get(DataSource);
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await runner.query('UPDATE bank_transactions SET "merchantKey" = $1 WHERE id = $2', [
				'EXPENSE:transfer to alex-sam example',
				rows.corrected,
			]);
			await runner.query('UPDATE bank_transactions SET "merchantKey" = $1 WHERE id = $2', [
				'EXPENSE:alex-sam exämple',
				rows.aiSibling,
			]);
			const snapshot = async (omitKey = false) =>
				runner.query(
					`SELECT to_jsonb(t) ${omitKey ? "- 'merchantKey'" : ''} AS state FROM bank_transactions t ORDER BY id`,
				);
			const before = await snapshot(true);
			const migration = ds.migrations.find(
				(entry) => entry.name === 'RefreshBankTransactionMerchantKeysForTransferPayees20261023230000',
			);
			await migration!.up(runner);
			expect(
				await runner.query('SELECT DISTINCT "merchantKey" FROM bank_transactions WHERE id = ANY($1::uuid[])', [
					[rows.corrected, rows.aiSibling],
				]),
			).toEqual([{merchantKey: 'EXPENSE:alex-sam example'}]);
			expect(await snapshot(true)).toEqual(before);
			const once = await snapshot();
			await migration!.up(runner);
			expect(await snapshot()).toEqual(once);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});

	it('lists exactly the rows the correction would change, without saving anything', async () => {
		const {ownerAgent, rows, reload, impactPath} = await seed();
		const response = await ownerAgent.get(impactPath('corrected', 'TRAVEL')).expect(200);

		expect(response.body).toEqual({
			action: 'APPLY',
			category: 'TRAVEL',
			total: 4,
			transactions: [
				expect.objectContaining({
					id: rows.pendingSibling,
					transactionDate: '2026-09-11',
					bookingDate: '2026-09-11',
				}),
				{
					id: rows.historySibling,
					date: '2026-09-09',
					transactionDate: null,
					bookingDate: '2026-09-09',
					displayDescription: 'Transfer to ALEX-SAM EXAMPLE',
					amount: '-12.00000000',
					currency: 'EUR',
					amountInBaseCurrency: null,
					category: 'EATING_OUT',
					categoryStatus: 'COMPLETED',
					categorySource: 'HISTORY',
					leftOutOfTotals: false,
					bankAccountHidden: false,
				},
				expect.objectContaining({id: rows.aiSibling, category: 'SHOPPING', categorySource: 'AI'}),
				expect.objectContaining({id: rows.failedSibling, category: null, categoryStatus: 'FAILED'}),
			],
		});
		expect(await reload('corrected')).toMatchObject({category: 'SHOPPING', categorySource: 'AI'});
	});

	it('says of each similar row, alone or in bulk, which day it counts on, its amount in the main currency and whether totals count it', async () => {
		const {agent} = await createOwner();
		const {connectionId, bankAccounts} = await storeBankData(agent, {
			accounts: [
				{
					transactions: [
						bankRow('2026-09-10', '-10.00', EXAMPLE_CAFE),
						bankRow('2026-09-09', '-11.00', {...EXAMPLE_CAFE, bookingDate: null, valueDate: '2026-09-09'}),
						bankRow('2026-09-08', '-12.00', {...EXAMPLE_CAFE, leftOutOfTotals: true}),
					],
				},
				{transactions: [bankRow('2026-09-07', '-13.00', EXAMPLE_CAFE)]},
			],
		});
		const [[corrected, valueDated, leftOut], [hidden]] = bankAccounts.map(({transactionIds}) => transactionIds);
		await agent
			.patch(`/bank-connections/${connectionId}/accounts/${bankAccounts[1].id}`)
			.send({isHidden: true})
			.expect(200);
		const counted = {leftOutOfTotals: false, bankAccountHidden: false};
		const similar = [
			{...counted, id: valueDated, date: '2026-09-09', bookingDate: null, amountInBaseCurrency: '-11.00'},
			{...counted, id: leftOut, date: '2026-09-08', amountInBaseCurrency: '-12.00', leftOutOfTotals: true},
			{...counted, id: hidden, date: '2026-09-07', amountInBaseCurrency: '-13.00', bankAccountHidden: true},
		];

		const alone = await agent.get(`/bank-transactions/${corrected}/category-impact?category=TRAVEL`).expect(200);
		const inBulk = await agent
			.post('/bank-transactions/bulk-category/preview')
			.send({transactionIds: [corrected], category: 'TRAVEL'})
			.expect(200);

		const byDate = (rows: {date: string}[]) => rows.sort((one, other) => (one.date < other.date ? 1 : -1));
		expect(byDate(alone.body.transactions)).toMatchObject(similar);
		expect(byDate(inBulk.body.transactions)).toMatchObject(similar);
	});

	it('leaves selected rows unchanged when a queued retry names an obsolete merchant key', async () => {
		const {ownerId, reload} = await seed();
		const before = await reload('aiSibling');
		await runJob({
			queue: BANK_TRANSACTION_CATEGORIZATION_QUEUE,
			job: APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
			data: {
				accountId: ownerId,
				merchantKey: 'EXPENSE:transfer to alex-sam example',
				followUps: followUps('TRAVEL', before.id),
			},
		});
		expect(await reload('aiSibling')).toEqual(before);
	});

	it('lists nothing when the correction would leave the owner without one consistent choice', async () => {
		const {ownerAgent, impactPath} = await seed();
		const response = await ownerAgent.get(impactPath('corrected', 'SHOPPING')).expect(200);

		expect(response.body).toEqual({action: null, category: null, total: 0, transactions: []});
	});

	it.each([
		['to NEEDS_REVIEW', 'corrected', 'NEEDS_REVIEW'],
		['on an own transfer', 'ownTransfer', 'SHOPPING'],
		['on a currency exchange', 'exchange', 'SHOPPING'],
	] as const)('does not count a correction %s as a choice', async (_, name, category) => {
		const {ownerAgent, impactPath} = await seed();
		const response = await ownerAgent.get(impactPath(name, category)).expect(200);

		expect(response.body).toMatchObject({action: 'APPLY', category: 'TRAVEL'});
	});

	it('rejects other owners and unknown categories', async () => {
		const {ownerAgent, otherAgent, impactPath} = await seed();
		await otherAgent.get(impactPath('corrected', 'TRAVEL')).expect(404, refusal(404, 'transaction_not_found'));
		const response = await ownerAgent.get(impactPath('corrected', 'NOT_A_CATEGORY')).expect(400);
		expectValidationMessage(response, /category/);
	});

	it('changes only the corrected row when no other row is selected', async () => {
		const {ownerAgent, rows, reload, impactPath} = await seed();
		await ownerAgent
			.patch(`/bank-transactions/${rows.cafeCorrected}/category`)
			.send({category: 'EATING_OUT'})
			.expect(200);

		expect(await reload('cafeCorrected')).toMatchObject({category: 'EATING_OUT', categorySource: 'MANUAL'});
		expect(await reload('cafeSibling')).toMatchObject({category: 'SHOPPING', categorySource: 'AI'});
		const response = await ownerAgent.get(impactPath('cafeCorrected', 'EATING_OUT')).expect(200);
		expect(response.body.transactions.map(({id}: {id: string}) => id)).toEqual([rows.cafeSibling]);
	});

	it.each([
		['an id that is not a UUID', followUps('TRAVEL', 'not-a-uuid')],
		['an unknown category', [{transactionId: randomUUID(), category: 'NOT_A_CATEGORY'}]],
		['no previewed category', [{transactionId: randomUUID()}]],
	])('rejects a similar transaction with %s', async (_, malformed) => {
		const {ownerAgent, rows, reload} = await seed();
		const response = await ownerAgent
			.patch(`/bank-transactions/${rows.corrected}/category`)
			.send({category: 'TRAVEL', followUps: malformed})
			.expect(400);
		expectValidationMessage(response, /followUps/);
		expect(await reload('corrected')).toMatchObject({category: 'SHOPPING', categorySource: 'AI'});
	});

	it('applies the correction only to selected rows the preview would list', async () => {
		const {ownerAgent, rows, reload} = await seed();
		const ineligible = [
			'differentPerson',
			'shortenedName',
			'manual',
			'alreadyApplied',
			'aiSameCategory',
			'processing',
			'ownTransfer',
			'exchange',
			'income',
			'otherOwner',
			'cafeSibling',
		] as const;
		const before = new Map(await Promise.all(ineligible.map(async (name) => [name, await reload(name)] as const)));

		await ownerAgent
			.patch(`/bank-transactions/${rows.corrected}/category`)
			.send({
				category: 'TRAVEL',
				followUps: followUps('TRAVEL', rows.aiSibling, ...ineligible.map((name) => rows[name]), randomUUID()),
			})
			.expect(200);

		expect(await reload('corrected')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
		const applied = await reload('aiSibling');
		expect(applied).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY', categoryStatus: 'COMPLETED'});
		expect(applied.categoryAppliedInputHash).toBe(applied.categoryInputHash);
		expect(await reload('historySibling')).toMatchObject({category: 'EATING_OUT', categorySource: 'HISTORY'});
		expect(await reload('failedSibling')).toMatchObject({category: null, categoryStatus: 'FAILED'});
		expect(await reload('pendingSibling')).toMatchObject({category: 'SHOPPING', categorySource: 'AI'});
		for (const name of ineligible) {
			const row = await reload(name);
			expect({name, ...categoryState(row)}).toEqual({name, ...categoryState(before.get(name)!)});
		}
	});
});
