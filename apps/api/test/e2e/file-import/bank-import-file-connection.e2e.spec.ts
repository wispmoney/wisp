import type {BankImportList, BankImportSummary} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {
	BANK_CONNECTION_ALERT_QUEUE,
	SCAN_BANK_CONNECTION_ALERTS_JOB,
} from '@modules/banking/alerts/bank-connection-alert-queue.constants';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {addBankAccount, fileConnection, importTables, ownerRows} from '../../utils/bank-import-data';
import {ARCHIVE, ARCHIVE_ROWS, OTHER_STATEMENT, debit, ofOtherAccount} from '../../utils/bank-import-files';
import {openDeliveringBank} from '../../utils/bank-sync-utils';
import {importFile, importFiles} from '../../utils/import-utils';
import {runJob} from '../../utils/job-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

enableFileImportE2e();

describe('The imported-files connection', () => {
	jest.setTimeout(60_000);

	const forceDueWithConsent = (connectionIds: string[], consentValidUntil: Date) =>
		importTables().connections.update(connectionIds, {
			nextSyncAt: new Date(Date.now() - 60_000),
			consentValidUntil,
			createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
		});

	const syncRunsOf = (connectionId: string) =>
		getApp()
			.get(DataSource)
			.getRepository(BankSyncRun)
			.countBy({bankConnection: {id: connectionId}});

	it('never syncs, refreshes, re-authorizes or alerts about the imported-files connection', async () => {
		const {id: ownerId, agent} = await createOwner();
		await importFile(agent, ARCHIVE);
		const connection = (await fileConnection(ownerId))!;
		const consentValidUntil = new Date(Date.now() + 60 * 60 * 1000);
		const bankAccount = await addBankAccount(agent, {}, {consentValidUntil: consentValidUntil.toISOString()});
		await forceDueWithConsent([connection.id, bankAccount.connectionId], consentValidUntil);
		const bank = await openDeliveringBank(bankAccount.connectionId);

		expect(await bank.sync()).toMatchObject({status: 'SUCCEEDED'});
		await runJob({queue: BANK_CONNECTION_ALERT_QUEUE, job: SCAN_BANK_CONNECTION_ALERTS_JOB});

		expect(await syncRunsOf(connection.id)).toBe(0);
		const [fileAfter, bankAfter] = await Promise.all([
			importTables().connections.findOneByOrFail({id: connection.id}),
			importTables().connections.findOneByOrFail({id: bankAccount.connectionId}),
		]);
		expect(fileAfter).toMatchObject({syncStatus: 'IDLE', consentFinalAlertFor: null, syncAlertFor: null});
		expect(bankAfter.consentFinalAlertFor ?? bankAfter.syncAlertFor).not.toBeNull();

		const refresh = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('Origin', ORIGIN)
			.expect(409);
		expect(refresh.body.code).toBe('file_connection_not_syncable');
		const reauthorize = await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Imported files', aspspCountry: 'ZZ'})
			.expect(409);
		expect(reauthorize.body.code).toBe('file_connection_not_syncable');

		const listed = await agent.get('/bank-connections').expect(200);
		expect(listed.body.find(({id}: {id: string}) => id === connection.id)).not.toHaveProperty('logo');
	});

	it('removes the imported-files connection with its accounts, rows and import history', async () => {
		const {id: ownerId, agent} = await createOwner();
		await importFiles(agent, [ARCHIVE, OTHER_STATEMENT]).expect(201);
		const connection = (await fileConnection(ownerId))!;
		const rows = await ownerRows(ownerId);

		await agent
			.delete(`/bank-connections/${connection.id}`)
			.send({keepAccounts: true})
			.expect(400, refusal(400, 'removal_unconfirmed'));
		expect(await ownerRows(ownerId)).toEqual(rows);
		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await ownerRows(ownerId)).toEqual([]);
		expect(await importTables().bankAccounts.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
	});

	it("removes one imported-files account with its rows and the imports only it holds, and touches no other account's rows or imports", async () => {
		const {id: ownerId, agent} = await createOwner();
		const archive = await importFile(agent, ARCHIVE);
		const removedAlone = await importFile(
			agent,
			Buffer.from(
				camt053([
					ofOtherAccount([
						{amount: '-11.00', bookingDate: '2026-03-14'},
						{amount: '-11.00', bookingDate: '2026-03-16'},
					]),
				]),
			),
		);
		const shared = await importFiles(agent, [
			Buffer.from(
				camt053([
					{
						sequence: '64',
						closing: '1000.00',
						closingDate: '2026-03-05',
						entries: [
							{
								amount: '3.00',
								reference: '6064000000000001',
								bookingDate: '2026-03-05',
								info: 'Example Shop',
							},
							debit('12.50', '2026-03-03', 'Example Shop'),
						],
					},
					{
						...ofOtherAccount([{amount: '-4.00', bookingDate: '2026-03-07'}]),
						sequence: '2',
						closing: '50.00',
						closingDate: '2026-03-07',
					},
					{
						...ofOtherAccount([
							{amount: '-6.00', bookingDate: '2026-03-09'},
							{amount: '-11.00', bookingDate: '2026-03-15'},
							{amount: '-11.00', bookingDate: '2026-03-15'},
						]),
						sequence: '3',
						opening: '40.00',
						openingDate: '2026-03-08',
						closing: '12.00',
						closingDate: '2026-03-15',
					},
				]),
			),
		]).expect(201);
		expect(shared.body).toMatchObject({rowsDoubtful: 3});
		const keptId: string = archive.body.accounts[0].id;
		const removedId: string = removedAlone.body.accounts[0].id;
		expect((shared.body as BankImportSummary).accounts.map(({id}) => id).sort()).toEqual(
			[keptId, removedId].sort(),
		);
		const connection = (await fileConnection(ownerId))!;
		const keptRows = async () =>
			importTables().transactions.find({
				where: {bankAccountId: keptId},
				order: {bookingDate: 'ASC', entryReference: 'ASC'},
			});
		const keptBefore = await keptRows();
		expect(keptBefore).toHaveLength(ARCHIVE_ROWS.length + 1);
		expect(await importTables().transactions.countBy({bankAccountId: removedId})).toBe(4);
		const otherOwner = await createOwner();
		const othersImport = await importFile(otherOwner.agent, OTHER_STATEMENT);
		const othersAccountId: string = othersImport.body.accounts[0].id;
		const othersConnection = (await fileConnection(otherOwner.id))!;
		const othersRows = await importTables().transactions.findBy({bankAccountId: othersAccountId});
		const sharedBefore = await importTables().imports.findOneByOrFail({id: shared.body.id});
		expect(new Set(sharedBefore.closingBalances.map(({bankAccountId}) => bankAccountId))).toEqual(
			new Set([keptId, removedId]),
		);
		expect(sharedBefore.statementGaps.map(({bankAccountId}) => bankAccountId)).toEqual([removedId]);
		await agent
			.delete(`/bank-connections/${othersConnection.id}/accounts/${othersAccountId}`)
			.send({confirmation: 'DELETE'})
			.expect(404, refusal(404, 'bank_account_not_found'));

		await agent
			.delete(`/bank-connections/${connection.id}/accounts/${removedId}`)
			.send({confirmation: 'DELETE'})
			.expect(204);

		expect(await importTables().bankAccounts.findOneBy({id: removedId})).toBeNull();
		expect(await importTables().transactions.countBy({bankAccountId: removedId})).toBe(0);
		expect(await importTables().imports.findOneBy({id: removedAlone.body.id})).toBeNull();
		expect(await importTables().imports.findOneByOrFail({id: shared.body.id})).toMatchObject({
			bankAccountIds: [keptId],
			createdBankAccountIds: [],
			closingBalances: sharedBefore.closingBalances.filter(({bankAccountId}) => bankAccountId === keptId),
			accountLastDays: sharedBefore.accountLastDays.filter(({bankAccountId}) => bankAccountId === keptId),
			statementGaps: [],
		});
		expect(
			(await importTables().doubtfulRows.findBy({importId: shared.body.id})).map(
				({bankAccountId}) => bankAccountId,
			),
		).toEqual([keptId]);
		expect(await importTables().imports.findOneByOrFail({id: archive.body.id})).toMatchObject({
			bankAccountIds: [keptId],
		});
		const listing = (await agent.get('/bank-imports').expect(200)).body as BankImportList;
		expect(listing.imports.map(({id}) => id).sort()).toEqual([archive.body.id, shared.body.id].sort());
		expect(listing.imports.find(({id}) => id === shared.body.id)).toMatchObject({rowsDoubtful: 1});
		expect(await keptRows()).toEqual(keptBefore);
		expect(await importTables().bankAccounts.findOneBy({id: keptId})).not.toBeNull();
		expect(await importTables().transactions.findBy({bankAccountId: othersAccountId})).toEqual(othersRows);
		expect(await importTables().imports.findOneBy({id: othersImport.body.id})).not.toBeNull();

		await agent
			.delete(`/bank-connections/${connection.id}/accounts/${removedId}`)
			.send({confirmation: 'DELETE'})
			.expect(404);
	});
});
