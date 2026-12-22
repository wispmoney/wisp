import {INVALID_REQUEST_MESSAGE, OTHER_BANK_ID} from '@wisp/contracts';

import {BankImportUploadQueue} from '@modules/file-import/api/bank-import-upload-queue';
import {MAX_DROP_BYTES} from '@modules/file-import/parsers/parse-limits';

import {enableFileImportE2e, getApp, getSessionCookie} from '../../setup/e2e.setup';
import {stopListening} from '../../utils/auth-utils';
import {fileConnection, importTables, missesOf, ownerRows} from '../../utils/bank-import-data';
import {ARCHIVE, CAMT_FILES, MT940_FILE, STATEMENT_FILES, TXT_FILE} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {layoutTables, mapLayout} from '../../utils/layout-proposal-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {openUpload} from '../../utils/raw-upload';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();

const invalidRequest = (field: string, rule: string) => ({
	statusCode: 400,
	code: 'invalid_request',
	message: INVALID_REQUEST_MESSAGE,
	fields: [{field, rule}],
});

const UNKNOWN_BANK = invalidRequest('bankId', 'bankId must name a bank of the list, or other.');

describe('Bank import uploads', () => {
	jest.setTimeout(60_000);

	afterEach(() => stopListening(getApp().getHttpServer()));

	async function createOwnerWithCookie() {
		const owner = await createOwner();
		const login = await owner.agent.post('/auth/login').send(owner.credentials).expect(200);
		return {...owner, cookie: getSessionCookie(login)!.split(';')[0]};
	}

	it('imports a drop just under 25 MB together', async () => {
		const {id: ownerId, agent} = await createOwner();
		const size = Math.floor(MAX_DROP_BYTES / STATEMENT_FILES.length) - 4096;
		const padded = STATEMENT_FILES.map((file) => Buffer.concat([file, Buffer.alloc(size - file.length, 0x0a)]));
		expect(padded.reduce((total, file) => total + file.length, 0)).toBeGreaterThan(MAX_DROP_BYTES - 16 * 1024);

		const response = await importFiles(agent, padded).expect(201);

		expect(response.body).toMatchObject({filesCount: 3, rowsParsed: 7, rowsAdded: 7});
		expect(await ownerRows(ownerId)).toHaveLength(7);
	});

	it('refuses a drop that grows past 25 MB as it streams in, with no length declared, and writes nothing', async () => {
		const {id: ownerId, cookie} = await createOwnerWithCookie();
		const upload = await openUpload(
			cookie,
			Array.from({length: 3}, () => Buffer.alloc(9 * 1024 * 1024, 0x20)),
			{declareLength: false},
		);

		upload.finish();

		expect(await upload.reply).toMatchObject({status: 413, body: {code: 'drop_too_large', file: null}});
		expect(await fileConnection(ownerId)).toBeNull();
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
	});

	it('reads at most two uploads at once, in arrival order, and lets a waiting upload whose client left go', async () => {
		const {agent, cookie} = await createOwnerWithCookie();
		const queue = getApp().get(BankImportUploadQueue);
		const uploadsAre = (reading: number, waiting: number) =>
			waitFor(
				async () => queue.uploads,
				(uploads) => uploads.reading === reading && uploads.waiting === waiting,
			);

		const first = await openUpload(cookie, [STATEMENT_FILES[0]]);
		await uploadsAre(1, 0);
		const second = await openUpload(cookie, [STATEMENT_FILES[1]]);
		await uploadsAre(2, 0);
		const third = await openUpload(cookie, [STATEMENT_FILES[2]]);
		await uploadsAre(2, 1);
		const leaving = await openUpload(cookie, [CAMT_FILES[3]]);
		await uploadsAre(2, 2);
		leaving.leave();
		await uploadsAre(2, 1);
		const fifth = await openUpload(cookie, [MT940_FILE]);
		await uploadsAre(2, 2);

		first.finish();
		expect(await first.reply).toMatchObject({status: 201});
		await uploadsAre(2, 1);
		third.finish();
		expect(await third.reply).toMatchObject({status: 201});
		await uploadsAre(2, 0);
		fifth.finish();
		expect(await fifth.reply).toMatchObject({status: 201});
		second.finish();
		expect(await second.reply).toMatchObject({status: 201});
		await uploadsAre(0, 0);

		await Promise.all([importFile(agent, TXT_FILE), importFile(agent, CAMT_FILES[3])]);
	});

	it('works out no columns while the column mapper is off', async () => {
		const {id: ownerId, agent} = await createOwner();
		const table = Buffer.from('Date,Amount\n2026-03-02,1.00\n');

		await agent.get('/bank-imports').expect(200, {imports: [], mapper: false});
		const refused = await agent
			.post('/bank-imports/layout-proposals')
			.set('Origin', ORIGIN)
			.attach('files', table, 'upload-0.bin')
			.expect(503);

		expect(refused.body).toMatchObject({code: 'mapper_unavailable', file: 1});
		expect(await layoutTables().proposals.countBy({accountId: ownerId})).toBe(0);
		expect(mapLayout).not.toHaveBeenCalled();
	});

	it('asks for at least one file', async () => {
		const {agent} = await createOwner();

		const refused = await agent
			.post('/bank-imports')
			.set('Origin', ORIGIN)
			.field('bankId', OTHER_BANK_ID)
			.expect(400);

		expect(refused.body).toEqual(invalidRequest('files', 'Choose at least one file to import.'));
	});

	it.each(['example-bank', 'ING', ''])(
		'refuses the picked bank "%s", which the list does not name',
		async (bankId) => {
			const {id: ownerId, agent} = await createOwner();

			const refused = await importFiles(agent, [ARCHIVE], {bankId}).expect(400);

			expect(refused.body).toEqual(UNKNOWN_BANK);
			expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		},
	);

	it('refuses text fields next to the files, and a layout proposal for a bank the list does not name', async () => {
		const {id: ownerId, agent} = await createOwner();

		expect((await importFiles(agent, [ARCHIVE]).field('note', 'example').expect(400)).body).toEqual(
			invalidRequest('note', 'Unexpected field.'),
		);
		const propose = () => agent.post('/bank-imports/layout-proposals').set('Origin', ORIGIN);
		const proposal = await propose().field('bankId', 'example-bank').attach('files', ARCHIVE, 'upload-0.bin');
		expect(proposal.status).toBe(400);
		expect(proposal.body).toEqual(UNKNOWN_BANK);
		const twoFiles = await propose()
			.attach('files', ARCHIVE, 'upload-0.bin')
			.attach('files', ARCHIVE, 'upload-1.bin');
		expect(twoFiles.body).toEqual(invalidRequest('files', 'Send exactly one file.'));
		const accountField = await propose().field('bankAccountId', ownerId).attach('files', ARCHIVE, 'upload-0.bin');
		expect(accountField.body).toEqual(invalidRequest('bankAccountId', 'Unexpected field.'));

		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
		expect(await missesOf(ownerId)).toEqual([]);
	});

	it('refuses an upload from another site', async () => {
		const {id: ownerId, agent} = await createOwner();

		await agent
			.post('/bank-imports')
			.set('Origin', 'https://other.example.test')
			.attach('files', ARCHIVE, 'a.zip')
			.expect(403);

		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
	});
});
