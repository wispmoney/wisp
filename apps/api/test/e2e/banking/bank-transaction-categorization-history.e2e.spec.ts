import type {TestBankTransactionInput} from '@wisp/contracts';

import {addDays} from '@core/time/days';
import {BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION} from '@modules/banking/categorization/bank-transaction-categorization.constants';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';

import {OTHER_EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableAiCategorizationE2e, enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {categorizeJob, listedRows, withoutSending} from '../../utils/ai-categorization';
import {RABOBANK_CSV, debit, localAccountStatement, revolutStatement} from '../../utils/bank-import-files';
import {bankRow, named} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {mockModelAnswers} from '../../utils/categorization-model';
import {importFile} from '../../utils/import-utils';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';

enableAiCategorizationE2e();
enableFileImportE2e();

type Row = TestBankTransactionInput;

const cardPurchase = {transactionType: 'CARD_PAYMENT', bankTransactionDescription: 'Card purchase'} as const;

describe('Calls and payment history sent to the categorization model', () => {
	jest.setTimeout(30_000);

	const model = mockModelAnswers();

	beforeEach(() => model.answerWith());

	afterAll(() => jest.restoreAllMocks());

	const calls = () =>
		model.categorize.mock.calls.map(([inputs, , options]) => ({
			rows: inputs.map(({correlationId}) => correlationId),
			options,
		}));

	it("sends each account's rows of a batch in one call that may not search, whatever their merchants", async () => {
		const purchase = (name: string) => ({
			...cardPurchase,
			...named(name),
			bookingDate: '2026-09-05',
			amount: '-15.00',
		});
		const owner = await createOwner();
		const other = await createOwner();
		const {ids, otherIds} = await withoutSending(async () => ({
			ids: (await storeNamedRows(owner.agent, {cafe: purchase('Example Cafe'), shop: purchase('Example Shop')}))
				.ids,
			otherIds: (await storeNamedRows(other.agent, {cafe: purchase('Example Cafe')})).ids,
		}));

		await runJob(categorizeJob([ids.cafe, otherIds.cafe, ids.shop]));

		expect(calls()).toEqual([
			{rows: [ids.cafe, ids.shop], options: {accountId: owner.id}},
			{rows: [otherIds.cafe], options: {accountId: other.id}},
		]);
		for (const id of [ids.cafe, ids.shop, otherIds.cafe])
			expect(await storedRow(id)).toMatchObject({
				categoryStatus: 'COMPLETED',
				categoryPromptVersion: BANK_TRANSACTION_CATEGORIZATION_PROMPT_VERSION,
			});
	});

	it.each([
		{
			given: 'queued rows, each once and newest first',
			send: (ids: string[]) =>
				getApp()
					.get(CategorizationScheduler)
					.enqueueForTransactions([...ids, ids[0]]),
			sent: (ids: string[]) => ids.toReversed(),
		},
		{
			given: 'the rows of one larger job',
			send: (ids: string[]) => runJob(categorizeJob(ids)),
			sent: (ids: string[]) => ids,
		},
	])('sends $given in calls of at most 50', async ({send, sent}) => {
		const {agent} = await createOwner();
		const {bankAccounts} = await withoutSending(() =>
			storeBankData(agent, {
				accounts: [
					{
						transactions: Array.from({length: 51}, (_, index) => ({
							...named(`Example Shop ${index}`),
							bookingDate: addDays('2026-07-01', index),
							amount: '-15.00',
						})),
					},
				],
			}),
		);
		const ids = bankAccounts[0].transactionIds;

		await send(ids);
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);

		const inOrder = sent(ids);
		expect(calls().map(({rows}) => rows)).toEqual([inOrder.slice(0, 50), inOrder.slice(50)]);
	});

	it.each([
		{
			known: "the bank's name and the country of the account's IBAN",
			file: RABOBANK_CSV,
			ownerBank: {name: 'Rabobank', country: 'NL'},
		},
		{
			known: "the bank's name alone",
			file: revolutStatement([['2026-09-05', '-7.00', 'EUR']]),
			ownerBank: {name: 'Revolut'},
		},
		{
			known: "the country in the bank's BIC",
			file: localAccountStatement('EXMPBEBB', [debit('7.00', '2026-09-05', 'Example Shop')]),
			ownerBank: {country: 'BE'},
		},
		{
			known: "an IBAN of another country than the bank's BIC",
			file: Buffer.from(
				camt053([
					{
						iban: OTHER_EXAMPLE_IBAN,
						servicerBic: 'EXMPNL2A',
						entries: [debit('7.00', '2026-09-05', 'Example Shop')],
					},
				]),
			),
			ownerBank: {country: 'DE'},
		},
		{
			known: 'nothing about the bank',
			file: localAccountStatement(null, [debit('7.00', '2026-09-05', 'Example Shop')]),
			ownerBank: undefined,
		},
	])("sends an imported account's bank when the file gives $known", async ({file, ownerBank}) => {
		const {agent} = await createOwner();
		await withoutSending(() => importFile(agent, file));
		const ids = (await listedRows(agent)).map(({id}) => id);

		await runJob(categorizeJob(ids));

		const inputs = [...model.inputs().values()];
		expect(inputs.length).toBeGreaterThan(0);
		for (const input of inputs) expect(input.ownerBank).toStrictEqual(ownerBank);
	});

	it("never applies the owner's manual category to another row; it is only a hint for the model", async () => {
		const ownerWith = async (category: 'TRANSPORTATION' | 'ENTERTAINMENT') => {
			const {agent} = await createOwner();
			const {ids} = await withoutSending(() =>
				storeNamedRows(agent, {
					chosen: {
						...bankRow('2026-09-04', '-20.00', {category, categorySource: 'MANUAL'}),
						...cardPurchase,
						description: 'BEA, Betaalpas BCK*Synthetic Rail 201,PAS001 NR:SY0001, 04.09.26/08:00 SYNTHTOWN',
					},
					next: {
						...cardPurchase,
						bookingDate: '2026-09-05',
						amount: '-15.00',
						description: 'BEA, Google Pay Synthetic Rail 305,PAS001 NR:SY0002, 05.09.26/17:30 SYNTHTOWN',
					},
				}),
			);
			return {next: ids.next, category};
		};
		const owners = [await ownerWith('TRANSPORTATION'), await ownerWith('ENTERTAINMENT')];

		await runJob(categorizeJob(owners.map(({next}) => next)));

		for (const {next, category} of owners) {
			expect(await storedRow(next)).toMatchObject({
				category: 'EATING_OUT',
				categorySource: 'AI',
				categoryProvider: 'claude-api',
			});
			expect(model.inputs().get(next)?.previousManualCategories).toEqual([
				{
					category,
					count: 1,
					recentExamples: [
						{
							amount: '-20.00',
							currency: 'EUR',
							date: '2026-09-04',
							text: expect.stringContaining('Synthetic Rail'),
						},
					],
				},
			]);
		}
	});

	it("sends the owner's one-off manual choice in the next row's hint, for the model to weigh", async () => {
		const market = (day: string, reference: string) => ({
			...cardPurchase,
			description: `BEA, Google Pay Synthetic Market,PAS001 NR:${reference}, ${day}.09.26/09:15 SYNTHTOWN`,
		});
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				oneOff: {
					...bankRow('2026-09-07', '-16.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
					...market('07', 'SY0005'),
				},
				usual: {...bankRow('2026-09-08', '-31.00', {category: 'GROCERIES'}), ...market('08', 'SY0006')},
				next: {...market('09', 'SY0007'), bookingDate: '2026-09-09', amount: '-17.00'},
			}),
		);

		await runJob(categorizeJob([ids.next]));

		const row = await storedRow(ids.next);
		expect(row).toMatchObject({category: 'EATING_OUT', categorySource: 'AI'});
		expect(await storedRow(ids.oneOff)).toMatchObject({
			category: 'HEALTH',
			categorySource: 'MANUAL',
			merchantKey: row.merchantKey,
		});
		expect(model.inputs().get(ids.next)?.previousManualCategories).toEqual([
			{
				category: 'HEALTH',
				count: 1,
				recentExamples: [
					expect.objectContaining({
						date: '2026-09-07',
						text: expect.stringContaining('Synthetic Market'),
					}),
				],
			},
		]);
	});

	it('sends the category of a card payment at one till as history for a payment at another till of that store', async () => {
		const till = (code: string) => ({...cardPurchase, ...named(`Example Market 0018 ${code}`)});
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				chosen: bankRow('2026-09-07', '-16.00', {
					...till('C21'),
					category: 'GROCERIES',
					categorySource: 'MANUAL',
				}),
				answered: bankRow('2026-09-08', '-31.00', {...till('C4'), category: 'SHOPPING'}),
				next: {...till('C46'), bookingDate: '2026-09-09', amount: '-17.00'},
			}),
		);

		await runJob(categorizeJob([ids.next]));

		const input = model.inputs().get(ids.next);
		expect(input?.previousManualCategories).toEqual([
			{
				category: 'GROCERIES',
				count: 1,
				recentExamples: [
					{amount: '-16.00', currency: 'EUR', date: '2026-09-07', text: 'Example Market 0018 C21'},
				],
			},
		]);
		expect(input?.counterpartyHistory).toEqual([
			expect.objectContaining({date: '2026-09-08', category: 'SHOPPING'}),
			expect.objectContaining({date: '2026-09-07', category: 'GROCERIES'}),
		]);
	});

	it("counts every manual choice for the merchant except the ones left in review, with each category's five newest as examples", async () => {
		const shop = {...cardPurchase, ...named('Example Shop')};
		const chosen = (bookingDate: string, amount: string, category: Row['category'] = 'SHOPPING') =>
			bankRow(bookingDate, amount, {...shop, category, categorySource: 'MANUAL'});
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				oldest: chosen('2026-08-01', '-7.00'),
				older: chosen('2026-08-02', '-6.10'),
				fifth: chosen('2026-08-03', '-100.00'),
				fourth: chosen('2026-08-04', '-5.50'),
				third: chosen('2026-08-05', '-1.23456789'),
				second: chosen('2026-08-06', '-12.345'),
				newest: {...chosen('2026-08-07', '-1.00'), counterpartyName: 'Example Shop', description: undefined},
				oneOff: chosen('2026-08-08', '-3.00', 'TRANSPORTATION'),
				inReview: chosen('2026-08-09', '-4.00', 'NEEDS_REVIEW'),
				next: {...shop, bookingDate: '2026-09-09', amount: '-17.00'},
			}),
		);

		await runJob(categorizeJob([ids.next]));

		const example = (date: string, amount: string, text: string | null = 'Example Shop') => ({
			amount,
			currency: 'EUR',
			date,
			text,
		});
		expect(model.inputs().get(ids.next)?.previousManualCategories).toEqual([
			{
				category: 'SHOPPING',
				count: 7,
				recentExamples: [
					example('2026-08-07', '-1.00', null),
					example('2026-08-06', '-12.345'),
					example('2026-08-05', '-1.23456789'),
					example('2026-08-04', '-5.50'),
					example('2026-08-03', '-100.00'),
				],
			},
			{category: 'TRANSPORTATION', count: 1, recentExamples: [example('2026-08-08', '-3.00')]},
		]);
	});

	it('sends earlier same-amount payments to the same payee only when there are at least two', async () => {
		const toHousemate = {
			transactionType: 'TRANSFER',
			counterpartyName: 'Example Housemate',
			description: 'To Example H',
		} as const;
		const paid = (day: string, amount: string, category: Row['category'], overrides: Partial<Row> = {}) =>
			bankRow(day, amount, {...toHousemate, category, ...overrides});
		const chosen = {categorySource: 'MANUAL'} as const;
		const {agent} = await createOwner();
		const {ids} = await withoutSending(() =>
			storeNamedRows(agent, {
				...Object.fromEntries(
					[1, 2, 3, 4, 5].flatMap((day) => [
						[`transfer${day}`, paid(`2026-05-0${day}`, '-640.00', 'TRANSFER_OUT')],
						[`housing${day}`, paid(`2026-07-0${day}`, '-640.00', 'HOUSING_AND_UTILITIES')],
					]),
				),
				firstChoice: paid('2026-08-10', '-640.00', 'HOUSING_AND_UTILITIES', chosen),
				withNote: paid('2026-06-28', '-640.00', 'HOUSING_AND_UTILITIES'),
				lastChoice: paid('2026-08-28', '-640.00', 'HOUSING_AND_UTILITIES', chosen),
				otherCurrency: paid('2026-08-15', '-640.00', 'SHOPPING', {...chosen, currency: 'RON'}),
				later: paid('2026-10-28', '-640.00', 'TRAVEL', chosen),
				otherAmount: paid('2026-08-20', '-12.00', 'GROCERIES', chosen),
				repeated: {...toHousemate, bookingDate: '2026-09-28', amount: '-640.00'},
				single: {...toHousemate, bookingDate: '2026-09-29', amount: '-12.00'},
			}),
		);
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route has no remittance text.
		await bankingRepositories().transactionRows.update(Object.values(ids), {remittanceInformation: 'To Example H'});
		await bankingRepositories().transactionRows.update(ids.withNote, {
			remittanceInformation: 'rent july IBAN NL91ABNA0417164300',
		});
		await bankingRepositories().transactionRows.update(ids.otherAmount, {
			remittanceInformation: 'food To Example H',
		});

		await runJob(categorizeJob([ids.repeated, ids.single]));

		const answered = (date: string, category: string) => ({date, category, source: 'AI', text: 'To Example H'});
		const picked = (date: string) => ({
			date,
			category: 'HOUSING_AND_UTILITIES',
			source: 'MANUAL',
			text: 'To Example H',
		});
		expect(model.inputs().get(ids.repeated)?.sameAmountPayments).toEqual([
			picked('2026-08-28'),
			picked('2026-08-10'),
			answered('2026-05-01', 'TRANSFER_OUT'),
			answered('2026-05-02', 'TRANSFER_OUT'),
			{
				date: '2026-06-28',
				category: 'HOUSING_AND_UTILITIES',
				source: 'AI',
				text: 'rent july IBAN [REDACTED] | To Example H',
			},
			answered('2026-07-01', 'HOUSING_AND_UTILITIES'),
		]);
		expect(model.inputs().has(ids.single)).toBe(true);
		expect(model.inputs().get(ids.single)?.sameAmountPayments).toBeUndefined();
	});

	describe('with the same counterparty', () => {
		const COUNTERPARTY_IBAN = 'DE89370400440532013000';
		const PROCESSOR_IBAN = 'GB82WEST12345698765432';
		const transfer = {transactionType: 'TRANSFER'} as const;
		const gym = {...transfer, ...named('Example Gym')};
		const paid = (day: string, amount: string, category: Row['category'], payee: Partial<Row>) =>
			bankRow(day, amount, {...payee, category});
		const entry = (date: string, amount: string, direction: 'EXPENSE' | 'INCOME', category: string) => ({
			date,
			amount,
			currency: 'EUR',
			direction,
			category,
		});

		it("sends the owner's bank and the earlier payments in both directions", async () => {
			const other = await createOwner();
			await storeNamedRows(other.agent, {
				gym: bankRow('2026-09-20', '-40.00', {
					...gym,
					category: 'ENTERTAINMENT',
					categorySource: 'MANUAL',
					counterpartyIban: COUNTERPARTY_IBAN,
				}),
			});
			const gymPayment = (day: string, amount: string) => paid(day, amount, 'HEALTH', gym);
			const gymRefund = (day: string, amount: string) => paid(day, amount, 'REFUND', gym);
			const {agent} = await createOwner();
			const {ids} = await withoutSending(() =>
				storeNamedRows(agent, {
					september: gymPayment('2026-09-01', '-30.00'),
					august: gymPayment('2026-08-01', '-30.00'),
					july: gymPayment('2026-07-01', '-31.00'),
					ibanOnly: paid('2026-06-01', '-32.00', 'HEALTH', {
						...transfer,
						counterpartyIban: COUNTERPARTY_IBAN,
					}),
					may: gymPayment('2026-05-01', '-33.00'),
					april: gymPayment('2026-04-01', '-34.00'),
					march: gymPayment('2026-03-01', '-35.00'),
					february: gymPayment('2026-02-01', '-36.00'),
					january: gymPayment('2026-01-01', '-37.00'),
					newestRefund: gymRefund('2026-09-15', '12.00'),
					secondRefund: gymRefund('2025-12-01', '13.00'),
					thirdRefund: gymRefund('2025-06-01', '14.00'),
					fourthRefund: gymRefund('2025-01-01', '15.00'),
					oldestRefund: gymRefund('2024-10-15', '16.00'),
					removedCategory: bankRow('2026-08-20', '-30.00', {...gym, categorySource: 'MANUAL'}),
					later: gymPayment('2026-10-01', '-38.00'),
					ownTransfer: gymPayment('2026-07-15', '-40.00'),
					uncategorized: {...gym, bookingDate: '2026-08-15', amount: '-39.00'},
					waiting: {
						...gym,
						bookingDate: '2026-09-30',
						amount: '-30.00',
						counterpartyIban: COUNTERPARTY_IBAN,
					},
				}),
			);
			await agent
				.patch(`/bank-transactions/${ids.ownTransfer}/own-transfer`)
				.send({override: 'MARKED'})
				.expect(200);
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request can choose a category the app has since removed.
			await bankingRepositories().transactionRows.update(ids.removedCategory, {
				category: 'RETIRED_CATEGORY' as never,
			});

			await runJob(categorizeJob([ids.waiting]));

			const input = model.inputs().get(ids.waiting);
			expect(input?.ownerBank).toEqual({name: 'ABN AMRO', country: 'NL'});
			expect(input?.previousManualCategories).toBeUndefined();
			expect(input?.sameAmountPayments).toEqual([
				{date: '2026-08-01', category: 'HEALTH', source: 'AI', text: 'Example Gym'},
				{date: '2026-09-01', category: 'HEALTH', source: 'AI', text: 'Example Gym'},
			]);
			expect(input?.counterpartyHistory).toEqual([
				entry('2026-09-15', '12.00', 'INCOME', 'REFUND'),
				entry('2026-07-01', '-31.00', 'EXPENSE', 'HEALTH'),
				entry('2026-06-01', '-32.00', 'EXPENSE', 'HEALTH'),
				entry('2026-05-01', '-33.00', 'EXPENSE', 'HEALTH'),
				entry('2026-04-01', '-34.00', 'EXPENSE', 'HEALTH'),
				entry('2026-03-01', '-35.00', 'EXPENSE', 'HEALTH'),
				entry('2026-02-01', '-36.00', 'EXPENSE', 'HEALTH'),
				entry('2025-12-01', '13.00', 'INCOME', 'REFUND'),
				entry('2025-06-01', '14.00', 'INCOME', 'REFUND'),
				entry('2025-01-01', '15.00', 'INCOME', 'REFUND'),
			]);
		});

		it('sends payments of the last two years only', async () => {
			const council = {...transfer, ...named('Example Council')};
			const {agent} = await createOwner();
			const {ids} = await withoutSending(() =>
				storeNamedRows(agent, {
					tooOld: paid('2024-10-04', '-118.00', 'TAXES_AND_GOVERNMENT', council),
					oldest: paid('2024-10-05', '-119.00', 'TAXES_AND_GOVERNMENT', council),
					newest: paid('2026-03-01', '-120.00', 'TAXES_AND_GOVERNMENT', council),
					refund: {...council, bookingDate: '2026-10-05', amount: '120.00'},
				}),
			);

			await runJob(categorizeJob([ids.refund]));

			const input = model.inputs().get(ids.refund);
			expect(input?.ownerBank).toEqual({name: 'ABN AMRO', country: 'NL'});
			expect(input?.counterpartyHistory).toEqual([
				entry('2026-03-01', '-120.00', 'EXPENSE', 'TAXES_AND_GOVERNMENT'),
				entry('2024-10-05', '-119.00', 'EXPENSE', 'TAXES_AND_GOVERNMENT'),
			]);
		});

		it('keeps merchants paid through one shared IBAN apart', async () => {
			const bakery = {...transfer, ...named('Example Bakery'), counterpartyIban: PROCESSOR_IBAN};
			const cinema = {...transfer, ...named('Example Cinema'), counterpartyIban: PROCESSOR_IBAN};
			const {agent} = await createOwner();
			const {ids} = await withoutSending(() =>
				storeNamedRows(agent, {
					bakeryBefore: paid('2026-09-05', '-6.00', 'GROCERIES', bakery),
					cinemaBefore: paid('2026-09-10', '-14.00', 'ENTERTAINMENT', cinema),
					bakery: {...bakery, bookingDate: '2026-09-30', amount: '-7.00'},
					cinema: {...cinema, bookingDate: '2026-09-30', amount: '-15.00'},
				}),
			);

			await runJob(categorizeJob([ids.bakery, ids.cinema]));

			expect(model.inputs().get(ids.bakery)?.counterpartyHistory).toEqual([
				entry('2026-09-05', '-6.00', 'EXPENSE', 'GROCERIES'),
			]);
			expect(model.inputs().get(ids.cinema)?.counterpartyHistory).toEqual([
				entry('2026-09-10', '-14.00', 'EXPENSE', 'ENTERTAINMENT'),
			]);
		});
	});

	it('sends the history of the merchant whose name starts a new merchant name, unless that merchant has its own', async () => {
		const past = (description: string, bookingDate: string, overrides: Partial<Row> = {}): Row =>
			bankRow(bookingDate, '-9.00', {description, ...overrides});
		const waiting = (description: string, overrides: Partial<Row> = {}): Row => ({
			amount: '-9.00',
			bookingDate: '2026-09-10',
			description,
			...overrides,
		});
		const pair = (...args: Parameters<typeof past>) => [past(...args), past(...args)];
		const {agent} = await createOwner();
		const stranger = await createOwner();
		await storeBankData(stranger.agent, {accounts: [{transactions: pair('Example Rides', '2026-08-01')}]});
		const otherAccount = [
			past('Example Rides', '2026-08-01', {category: 'EATING_OUT', categorySource: 'MANUAL'}),
			past('Example Rides', '2026-08-02', {category: 'EATING_OUT', categorySource: 'MANUAL'}),
			past('Example Rides', '2026-08-03', {category: 'EATING_OUT', categorySource: 'HISTORY'}),
		];
		const history = [
			past('Example Rides', '2026-08-04', {category: 'TRANSPORTATION'}),
			past('Example Rides', '2026-08-05', {category: 'TRANSPORTATION', categorySource: 'MANUAL'}),
			...pair('Example Rides', '2026-08-06', {category: 'NEEDS_REVIEW'}),
			...pair('Example Rides', '2026-08-06', {category: 'HEALTH', categoryStatus: 'PENDING'}),
			...pair('Example Rides', '2026-09-11', {category: 'TRAVEL'}),
			...pair('Example Rides', '2024-09-01', {category: 'INSURANCE'}),
			...pair('Example Rides', '2026-08-07', {amount: '9.00', category: 'REFUND'}),
			past('Example Rides', '2026-08-08', {category: 'SERVICES', pending: true}),
			past('Example Rides', '2026-08-08', {category: 'SERVICES', amount: '-9.50'}),
			...pair('Example Rides B.V.*Exampletown', '2026-09-01', {category: 'NEEDS_REVIEW'}),
			...pair('Example Market', '2026-08-01', {category: 'GROCERIES'}),
			...pair('Example Market North', '2026-08-02', {category: 'SHOPPING'}),
			past('Example Market North', '2026-08-03', {category: 'TRAVEL'}),
			...pair('Example Market North Pier', '2026-08-01', {category: 'NEEDS_REVIEW'}),
			past('Example Market North Pier', '2026-08-02', {category: 'ENTERTAINMENT'}),
			...pair('Example Bakery', '2026-08-01', {category: 'GROCERIES'}),
			past('Example Bakery Station', '2026-07-01', {category: 'EATING_OUT', amount: '-3.00'}),
			...Array.from({length: 6}, () => past('Example Bakery Station', '2026-08-01', {category: 'NEEDS_REVIEW'})),
			...pair('Example Florist', '2026-08-01', {category: 'SHOPPING'}),
			past('Example Florist Station', '2026-07-01', {
				amount: '9.00',
				category: 'REFUND',
			}),
			...Array.from({length: 4}, () =>
				past('Example Florist Station', '2026-08-01', {
					amount: '9.00',
					category: 'NEEDS_REVIEW',
				}),
			),
			...pair('Example Friend', '2026-08-01', {category: 'TRANSFER_OUT'}),
			...pair('Transfer to Example Person', '2026-08-01', {
				counterpartyName: 'Example Person',
				category: 'GIFTS_AND_DONATIONS',
			}),
			past('Example Kiosk Ref 12345678', '2026-08-01', {category: 'SHOPPING', categorySource: 'MANUAL'}),
		];
		const next = [
			waiting('Example Rides B.V.*Exampletown'),
			waiting('Example Market North Pier 7'),
			waiting('Example Kiosk Ref 12345678 Central'),
			waiting('Example Bakery Station'),
			waiting('Example Florist Station'),
			waiting('Example Person Plumbing'),
			waiting('Transfer to Example Market Person', {counterpartyName: 'Example Market Person'}),
			waiting('Example Friend Senior', {bookingDate: '2024-08-20'}),
			waiting('Example Friend Junior'),
			waiting('Example Ridesharing', {bookingDate: '2026-09-30'}),
		];

		const {bankAccounts} = await withoutSending(() =>
			storeBankData(agent, {accounts: [{transactions: [...history, ...next]}, {transactions: otherAccount}]}),
		);
		const [branch, nestedBranch, pickedOnce, ...withoutRelated] = bankAccounts[0].transactionIds.slice(
			history.length,
		);

		await runJob(categorizeJob([branch, nestedBranch, pickedOnce, ...withoutRelated]));

		const inputs = model.inputs();
		expect(inputs.get(branch)?.relatedMerchant).toEqual({
			name: 'example rides',
			payments: [
				{category: 'TRANSPORTATION', source: 'AI', sameAccount: true, count: 1},
				{category: 'TRANSPORTATION', source: 'MANUAL', sameAccount: true, count: 1},
				{category: 'EATING_OUT', source: 'MANUAL', sameAccount: false, count: 3},
			],
		});
		expect(inputs.get(nestedBranch)?.relatedMerchant).toEqual({
			name: 'example market north',
			payments: [{category: 'SHOPPING', source: 'AI', sameAccount: true, count: 2}],
		});
		expect(inputs.get(pickedOnce)?.relatedMerchant).toEqual({
			name: 'example kiosk ref [REDACTED]',
			payments: [{category: 'SHOPPING', source: 'MANUAL', sameAccount: true, count: 1}],
		});
		for (const id of withoutRelated) {
			expect(inputs.has(id)).toBe(true);
			expect(inputs.get(id)?.relatedMerchant).toBeUndefined();
		}
	});
});
