import type {Account} from '@modules/account/account.entity';

import type {BankRequestService} from '../bank-requests/bank-request.service';
import type {BankImportService} from '../importing/bank-import.service';
import type {ExistingImportActionsService} from '../importing/existing-import-actions.service';
import type {BankImportLayoutService} from '../saved-layouts/bank-import-layout.service';
import {BankImportController} from './bank-import.controller';

const INVALID_REQUEST = {status: 400, code: 'invalid_request'};

describe('BankImportController', () => {
	const account = {id: '00000000-0000-4000-8000-000000000001'} as Account;
	const importFiles = jest.fn().mockResolvedValue({});
	const propose = jest.fn().mockResolvedValue({});
	const controller = new BankImportController(
		{importFiles} as unknown as BankImportService,
		{} as ExistingImportActionsService,
		{propose} as unknown as BankImportLayoutService,
		{} as BankRequestService,
	);
	const file = {buffer: Buffer.from('synthetic')};
	const notAnArray = {length: 1, 0: file, map: () => [file.buffer]} as unknown as {buffer: Buffer}[];

	beforeEach(() => jest.clearAllMocks());

	it('takes only an array of exactly one file to work out its columns', async () => {
		await expect(controller.proposeLayout(notAnArray, undefined, account)).rejects.toMatchObject(INVALID_REQUEST);
		await expect(controller.proposeLayout([file, file], undefined, account)).rejects.toMatchObject(INVALID_REQUEST);
		await expect(controller.proposeLayout(undefined, undefined, account)).rejects.toMatchObject(INVALID_REQUEST);
		expect(propose).not.toHaveBeenCalled();

		await controller.proposeLayout([file], undefined, account);
		expect(propose).toHaveBeenCalledWith(account.id, file.buffer, null);
	});

	it('takes only an array of files to import', async () => {
		await expect(
			controller.importFiles(notAnArray, undefined, undefined, undefined, account),
		).rejects.toMatchObject(INVALID_REQUEST);
		await expect(controller.importFiles([], undefined, undefined, undefined, account)).rejects.toMatchObject(
			INVALID_REQUEST,
		);
		expect(importFiles).not.toHaveBeenCalled();

		await controller.importFiles([file], undefined, undefined, undefined, account);
		expect(importFiles).toHaveBeenCalledWith(account.id, [file.buffer], {bankAccountId: null, bankId: null});
	});
});
