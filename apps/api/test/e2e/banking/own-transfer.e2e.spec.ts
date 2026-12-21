import {INestApplication} from '@nestjs/common';
import type {TestBankTransactionInput} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {DataSource, DeepPartial, In, IsNull, Not} from 'typeorm';

import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {recomputeOwnTransfersAndCategories} from '@modules/banking/own-transfer/own-transfer-category';
import type {OwnTransferRecomputeScope} from '@modules/banking/own-transfer/own-transfer-recompute';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';

enableFileImportE2e();

const IBANS = ['NL91ABNA0417164300', 'GB82WEST12345698765432', 'DE89370400440532013000'];
const UNSTORED_IBAN = 'FR1420041010050500013M02606';
const AMOUNTS = Array.from({length: 20}, (_, index) => `${10 + index * 5}.50`);
const HOLDER = 'Jane Example';
const OTHER_PERSON = 'John Sample';

/** Enable Banking: hashes an IBAN account's identification in this shape. */
function identificationHash(iban: string, currency: string): string {
	const header = Buffer.from(
		JSON.stringify([
			['account', 'account_id', 'iban'],
			['account', 'currency'],
		]),
	);
	const digest = createHash('sha256').update(`[\n"${iban}",\n"${currency}"\n]`).digest();
	return `${header.toString('base64url')}.${digest.toString('base64url')}`;
}

function random(seed: number) {
	let state = seed;
	const next = () => {
		state = (state + 0x6d2b79f5) | 0;
		let value = Math.imul(state ^ (state >>> 15), 1 | state);
		value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
		return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
	};
	return {
		chance: (probability: number) => next() < probability,
		pick: <T>(values: readonly T[]) => values[Math.floor(next() * values.length)],
		integer: (max: number) => Math.floor(next() * max),
		uuid: () => {
			const hex = Array.from({length: 4}, () =>
				Math.floor(next() * 2 ** 32)
					.toString(16)
					.padStart(8, '0'),
			).join('');
			return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
		},
	};
}

describe('Own-transfer recompute', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;
	let dataSource: DataSource;
	const recompute = async (ownerId: string, scope?: OwnTransferRecomputeScope) =>
		(await dataSource.transaction((manager) => recomputeOwnTransfersAndCategories(manager, ownerId, scope))).result;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		dataSource = app.get(DataSource);
	});

	it('recomputes around changed rows with the same result as recomputing the whole history', async () => {
		const owner = await createOwner();
		const connection = await fixtures.createConnection(owner);
		const accounts = await fixtures.createBankAccounts(connection, [
			...IBANS.map((iban) => ({iban, name: HOLDER})),
			{iban: null, name: HOLDER, identificationHash: identificationHash(UNSTORED_IBAN, 'EUR')},
		]);
		const generator = random(20261113);
		const rowIds = random(20261114);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures writes only what the route can't: here fixed ids, exchange labels on any row and edits that skip the recompute.
		const createRow = (account: (typeof accounts)[number], values: DeepPartial<BankTransaction>) =>
			fixtures.createTransaction(account, {...values, id: rowIds.uuid()});
		const named = `SEPA Overboeking Naam: ${HOLDER} Omschrijving: savings`;
		const day = (offset: number) => new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);
		const rowValues = (offset = generator.integer(28)): DeepPartial<BankTransaction> => {
			const debit = generator.chance(0.5);
			const date = day(offset);
			return {
				amount: `${debit ? '-' : ''}${generator.pick(AMOUNTS)}`,
				creditDebitIndicator: debit ? 'DBIT' : 'CRDT',
				bookingDate: date,
				valueDate: date,
				transactionStatus: generator.chance(0.1) ? 'PDNG' : 'BOOK',
				transactionType: generator.chance(0.1) ? 'CARD_PAYMENT' : null,
				counterpartyIban: generator.chance(0.4) ? generator.pick(IBANS) : null,
				counterpartyName: generator.chance(0.3)
					? generator.pick([HOLDER, HOLDER.toUpperCase(), OTHER_PERSON])
					: null,
				description: generator.chance(0.2) ? named : 'Example Shop',
				ownTransferOverride: generator.chance(0.05) ? generator.pick(['MARKED', 'UNMARKED']) : null,
				financialEventType: generator.chance(0.05)
					? BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE
					: null,
			};
		};
		const createRows = async (count: number) => {
			const rows: Array<[(typeof accounts)[number], DeepPartial<BankTransaction>]> = [];
			for (let index = 0; index < count; index++) {
				const account = generator.pick(accounts);
				const offset = generator.integer(28);
				const values = rowValues(offset);
				rows.push([account, values]);
				if (!generator.chance(0.5)) continue;
				const other = generator.pick(accounts.filter(({id}) => id !== account.id));
				const partnerOffset = offset + generator.integer(8);
				if (generator.chance(0.6)) values.counterpartyIban = other.iban;
				rows.push([
					other,
					{
						...rowValues(partnerOffset),
						amount: String(values.amount).startsWith('-')
							? String(values.amount).slice(1)
							: `-${values.amount}`,
						creditDebitIndicator: values.creditDebitIndicator === 'DBIT' ? 'CRDT' : 'DBIT',
						counterpartyIban: generator.chance(0.5) ? account.iban : null,
						description: generator.chance(0.5) ? named : 'Example Shop',
					},
				]);
			}
			const created = [];
			for (const [account, values] of rows) created.push(await createRow(account, values));
			return created.map(({id}) => id);
		};
		const snapshot = async () => ({
			transactions: await fixtures.transactions.find({
				select: {
					id: true,
					ownTransferEvidence: true,
					ownTransferCounterpartId: true,
					category: true,
					categoryStatus: true,
					categoryProvider: true,
				},
				where: accounts.map(({id}) => ({bankAccountId: id})),
				order: {id: 'ASC'},
			}),
			ibans: (
				await fixtures.bankAccounts.find({where: {bankConnection: {id: connection.id}}, order: {id: 'ASC'}})
			).map(({iban}) => iban),
		});

		const ids = await createRows(150);
		await recompute(owner.id);
		await expect(recompute(owner.id, {transactionIds: []})).resolves.toMatchObject({
			transactionsChanged: 0,
		});

		let scopedChanges = 0;
		let removedPendingPairs = 0;
		for (let round = 0; round < 8; round++) {
			const changed = await createRows(4);
			const pendingAmount = generator.pick(AMOUNTS);
			const pendingDate = day(generator.integer(28));
			for (const [account, values] of [
				[
					accounts[0],
					{amount: `-${pendingAmount}`, transactionStatus: 'PDNG', counterpartyIban: accounts[1].iban},
				],
				[accounts[1], {amount: pendingAmount, transactionStatus: 'BOOK'}],
			] as const) {
				const transaction = await createRow(account, {
					...values,
					creditDebitIndicator: values.amount.startsWith('-') ? 'DBIT' : 'CRDT',
					bookingDate: pendingDate,
					valueDate: pendingDate,
					description: 'Example Shop',
				});
				changed.push(transaction.id);
			}
			for (let edit = 0; edit < 12; edit++) {
				const id = generator.pick(ids);
				const {
					amount,
					bookingDate,
					transactionStatus,
					financialEventType,
					counterpartyIban,
					counterpartyName,
					ownTransferOverride,
				} = rowValues();
				const update = generator.pick([
					{amount},
					{bookingDate, valueDate: bookingDate},
					{transactionStatus},
					{financialEventType},
					{counterpartyIban},
					{counterpartyName},
					{counterpartyName: generator.pick([HOLDER, OTHER_PERSON])},
					{ownTransferOverride},
				]);
				await fixtures.transactions.update(id, update as DeepPartial<BankTransaction>);
				changed.push(id);
			}
			const paired = await fixtures.transactions.find({
				select: {id: true, amount: true},
				where: accounts.map(({id}) => ({bankAccountId: id, ownTransferCounterpartId: Not(IsNull())})),
				order: {id: 'ASC'},
			});
			const moved = generator.pick(paired);
			await fixtures.transactions.update(moved.id, {amount: `${moved.amount.startsWith('-') ? '-' : ''}7.25`});
			changed.push(moved.id);
			const pairedPending = await fixtures.transactions.find({
				select: {id: true, ownTransferCounterpartId: true},
				where: accounts.map(({id}) => ({
					bankAccountId: id,
					transactionStatus: 'PDNG',
					ownTransferCounterpartId: Not(IsNull()),
				})),
				order: {id: 'ASC'},
			});
			if (pairedPending.length > 0) {
				const removed = generator.pick(pairedPending);
				await fixtures.transactions.delete(removed.id);
				removedPendingPairs += 1;
				changed.push(removed.ownTransferCounterpartId!);
			}
			if (round === 5) {
				changed.push(...(await createRows(1)));
				await fixtures.transactions.update(changed.at(-1)!, {counterpartyIban: UNSTORED_IBAN, currency: 'EUR'});
			}
			ids.push(...changed);

			scopedChanges += (await recompute(owner.id, {transactionIds: changed})).transactionsChanged;
			const scoped = await snapshot();
			await expect(recompute(owner.id)).resolves.toEqual({
				accountIbansAdded: 0,
				transactionsChanged: 0,
				changedIds: [],
			});
			expect(await snapshot()).toEqual(scoped);
		}
		expect(scopedChanges).toBeGreaterThan(20);
		expect(removedPendingPairs).toBeGreaterThan(4);
		expect((await snapshot()).ibans).toContain(UNSTORED_IBAN);
		const nameOnly = await fixtures.transactions.countBy(
			accounts.map(({id}) => ({bankAccountId: id, ownTransferEvidence: 'NAME', description: 'Example Shop'})),
		);
		expect(nameOnly).toBeGreaterThan(2);
		const byDescription = await fixtures.transactions.countBy(
			accounts.map(({id}) => ({bankAccountId: id, ownTransferEvidence: 'DESCRIPTION'})),
		);
		expect(byDescription).toBeGreaterThan(2);
	}, 30_000);

	it('pairs same-day legs by their shared description within one bank connection and within one imported bank', async () => {
		const leg = (amount: string, description: string): TestBankTransactionInput => ({
			amount,
			bookingDate: '2026-02-03',
			transactionType: 'TRANSFER',
			description,
		});
		const {bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{transactions: [leg('-100.00', 'To EUR Pocket')]},
						{name: HOLDER, transactions: [leg('100.00', 'To EUR Pocket')]},
					],
				},
				{
					statementFiles: true,
					accounts: [
						{
							bankName: 'Example Bank',
							transactions: [leg('-30.00', 'Transfer to savings'), leg('-40.00', 'Transfer to savings')],
						},
						{bankName: 'Example Bank', transactions: [leg('30.00', 'TRANSFER TO SAVINGS')]},
						{bankName: 'Sample Bank', transactions: [leg('40.00', 'Transfer to savings')]},
					],
				},
			],
		});
		const [[connectionOut], [connectionIn], [fileOut, otherBankOut], [fileIn], [otherBankIn]] = bankData.flatMap(
			({bankAccounts}) => bankAccounts.map(({transactionIds}) => transactionIds),
		);

		const stored = await dataSource.getRepository(BankTransaction).find({
			select: {id: true, ownTransferEvidence: true, ownTransferCounterpartId: true},
			where: {id: In([connectionOut, connectionIn, fileOut, fileIn, otherBankOut, otherBankIn])},
		});
		expect(Object.fromEntries(stored.map(({id, ...own}) => [id, own]))).toEqual({
			[connectionOut]: {ownTransferEvidence: 'DESCRIPTION', ownTransferCounterpartId: connectionIn},
			[connectionIn]: {ownTransferEvidence: 'DESCRIPTION', ownTransferCounterpartId: connectionOut},
			[fileOut]: {ownTransferEvidence: 'DESCRIPTION', ownTransferCounterpartId: fileIn},
			[fileIn]: {ownTransferEvidence: 'DESCRIPTION', ownTransferCounterpartId: fileOut},
			[otherBankOut]: {ownTransferEvidence: null, ownTransferCounterpartId: null},
			[otherBankIn]: {ownTransferEvidence: null, ownTransferCounterpartId: null},
		});
	});
});
