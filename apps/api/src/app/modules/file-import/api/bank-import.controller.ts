import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Param,
	Post,
	UploadedFiles,
	UseGuards,
	UseInterceptors,
} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type AddBankImportNeverSentRowsRequest,
	type BankImportBanks,
	type BankImportCorrectedLayoutProposal,
	type BankImportDecidedRow,
	type BankImportDoubtfulRow,
	type BankImportLayout,
	type BankImportLayoutProposal,
	type BankImportList,
	type BankImportNeverSentRow,
	type BankImportPreview,
	type BankImportSummary,
	type ConfirmBankImportLayoutProposalRequest,
	type CreateBankRequest,
	type ResolveBankImportDoubtfulRowRequest,
	addBankImportNeverSentRowsRequestSchema,
	confirmBankImportLayoutProposalRequestSchema,
	createBankRequestSchema,
	isPickableBankId,
	resolveBankImportDoubtfulRowRequestSchema,
} from '@wisp/contracts';
import {z} from 'zod';

import {invalidRequest} from '@core/errors/wisp.error';
import {UuidPipe} from '@core/validation/uuid.pipe';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {BankImportRefusalError} from '../bank-import-refusal.error';
import {BankRequestService} from '../bank-requests/bank-request.service';
import {BankImportRequest, BankImportService} from '../importing/bank-import.service';
import {ExistingImportActionsService} from '../importing/existing-import-actions.service';
import {ACCOUNT_CHOICE_NEW, AccountChoices} from '../importing/statement-placement.service';
import {BankImportLayoutService} from '../saved-layouts/bank-import-layout.service';
import {BANK_IMPORT_MAPPING_FIELD, parseLayoutCorrection} from '../saved-layouts/layout-correction';
import {
	BANK_IMPORT_ACCOUNT_CHOICES_FIELD,
	BANK_IMPORT_ACCOUNT_FIELD,
	BANK_IMPORT_BANK_FIELD,
	BANK_IMPORT_ID_FIELD,
	BankImportUploadInterceptor,
	LayoutCorrectionUploadInterceptor,
} from './bank-import-upload.interceptor';
import {FileImportEnabledGuard} from './file-import-enabled.guard';

const NO_FILES = 'Choose at least one file to import.';
const UNEXPECTED_FIELD = 'Unexpected field.';
const INVALID_ACCOUNT_ID = 'bankAccountId must be a UUID.';
const ACCOUNT_FIELDS_COMBINED = 'Send bankAccountId or accountChoices, not both.';
const ONE_FILE = 'Send exactly one file.';
const INVALID_IMPORT_ID = 'importId must be a version 4 UUID.';
const INVALID_BANK_ID = 'bankId must name a bank of the list, or other.';
const UUID_PIPE = new UuidPipe('4');
const ANY_UUID = z.uuid();
const UUID_V4 = z.uuidv4();
const isUuid = (value: unknown): value is string =>
	typeof value === 'string' && ANY_UUID.safeParse(value.toLowerCase()).success;
const isImportId = (value: unknown): value is string => UUID_V4.safeParse(value).success;

@Controller('bank-imports')
@UseGuards(FileImportEnabledGuard)
export class BankImportController {
	constructor(
		private readonly bankImportService: BankImportService,
		private readonly existingImports: ExistingImportActionsService,
		private readonly layoutService: BankImportLayoutService,
		private readonly bankRequestService: BankRequestService,
	) {}

	@Post()
	@HttpCode(201)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	@UseInterceptors(BankImportUploadInterceptor)
	async importFiles(
		@UploadedFiles() files: {buffer: Buffer}[] | undefined,
		@Body(BANK_IMPORT_ACCOUNT_FIELD) bankAccountId: unknown,
		@Body(BANK_IMPORT_ACCOUNT_CHOICES_FIELD) accountChoices: unknown,
		@Body(BANK_IMPORT_BANK_FIELD) bankField: unknown,
		@CurrentAccount() account: Account,
		@Body(BANK_IMPORT_ID_FIELD) importId?: unknown,
	): Promise<BankImportSummary> {
		const drop = parseDrop(files, bankAccountId, accountChoices, bankField);
		if (importId !== undefined && !isImportId(importId)) {
			throw invalidRequest([{field: BANK_IMPORT_ID_FIELD, rule: INVALID_IMPORT_ID}]);
		}
		return this.bankImportService.importFiles(account.id, drop.files, {...drop.request, importId});
	}

	@Post('preview')
	@HttpCode(200)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	@UseInterceptors(BankImportUploadInterceptor)
	async previewFiles(
		@UploadedFiles() files: {buffer: Buffer}[] | undefined,
		@Body(BANK_IMPORT_ACCOUNT_FIELD) bankAccountId: unknown,
		@Body(BANK_IMPORT_ACCOUNT_CHOICES_FIELD) accountChoices: unknown,
		@Body(BANK_IMPORT_BANK_FIELD) bankField: unknown,
		@CurrentAccount() account: Account,
	): Promise<BankImportPreview> {
		const drop = parseDrop(files, bankAccountId, accountChoices, bankField);
		return this.bankImportService.previewFiles(account.id, drop.files, drop.request);
	}

	@Get()
	async findAll(@CurrentAccount() account: Account): Promise<BankImportList> {
		return {imports: await this.bankImportService.findAll(account.id), mapper: this.layoutService.mapperEnabled()};
	}

	@Post('layout-proposals')
	@HttpCode(201)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	@UseInterceptors(BankImportUploadInterceptor)
	async proposeLayout(
		@UploadedFiles() files: {buffer: Buffer}[] | undefined,
		@Body() fields: Record<string, unknown> | undefined,
		@CurrentAccount() account: Account,
	): Promise<BankImportLayoutProposal> {
		const {[BANK_IMPORT_BANK_FIELD]: bankField, ...rest} = fields ?? {};
		const [extraField] = Object.keys(rest);
		if (extraField !== undefined) throw invalidRequest([{field: extraField, rule: UNEXPECTED_FIELD}]);
		if (!Array.isArray(files) || files.length !== 1) throw invalidRequest([{field: 'files', rule: ONE_FILE}]);
		return this.layoutService.propose(account.id, files[0].buffer, parseBankId(bankField));
	}

	@Post('bank-requests')
	@HttpCode(204)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	async requestBank(
		@Body(new ZodValidationPipe(createBankRequestSchema)) body: CreateBankRequest,
		@CurrentAccount() account: Account,
	): Promise<void> {
		await this.bankRequestService.create(account.id, body);
	}

	@Post('layout-proposals/:proposalId/confirm')
	@HttpCode(201)
	async confirmLayout(
		@Param('proposalId', UUID_PIPE) proposalId: string,
		@Body(new ZodValidationPipe(confirmBankImportLayoutProposalRequestSchema))
		body: ConfirmBankImportLayoutProposalRequest,
		@CurrentAccount() account: Account,
	): Promise<BankImportLayout> {
		return this.layoutService.confirm(account.id, proposalId, body);
	}

	@Post('layout-proposals/:proposalId/correct')
	@HttpCode(200)
	@Throttle({default: {limit: 10, ttl: minutes(1)}})
	@UseInterceptors(LayoutCorrectionUploadInterceptor)
	async correctLayout(
		@Param('proposalId', UUID_PIPE) proposalId: string,
		@UploadedFiles() files: {buffer: Buffer}[] | undefined,
		@Body() fields: Record<string, unknown> | undefined,
		@CurrentAccount() account: Account,
	): Promise<BankImportCorrectedLayoutProposal> {
		if (!Array.isArray(files) || files.length !== 1) throw invalidRequest([{field: 'files', rule: ONE_FILE}]);
		return this.layoutService.correct(
			account.id,
			proposalId,
			files[0].buffer,
			parseLayoutCorrection(fields?.[BANK_IMPORT_MAPPING_FIELD]),
		);
	}

	@Post('layout-proposals/:proposalId/reject')
	@HttpCode(204)
	async rejectLayout(
		@Param('proposalId', UUID_PIPE) proposalId: string,
		@CurrentAccount() account: Account,
	): Promise<void> {
		await this.layoutService.reject(account.id, proposalId);
	}

	@Get('layouts')
	async findLayouts(@CurrentAccount() account: Account): Promise<BankImportLayout[]> {
		return this.layoutService.findLayouts(account.id);
	}

	@Get('layout-proposals/:proposalId/banks')
	async findBanks(
		@Param('proposalId', UUID_PIPE) proposalId: string,
		@CurrentAccount() account: Account,
	): Promise<BankImportBanks> {
		return this.layoutService.knownBanks(account.id, proposalId);
	}

	@Delete('layouts/:layoutId')
	@HttpCode(204)
	async removeLayout(
		@Param('layoutId', UUID_PIPE) layoutId: string,
		@CurrentAccount() account: Account,
	): Promise<void> {
		await this.layoutService.removeLayout(account.id, layoutId);
	}

	@Get(':importId/doubtful-rows')
	async findDoubtfulRows(
		@Param('importId', UUID_PIPE) importId: string,
		@CurrentAccount() account: Account,
	): Promise<BankImportDoubtfulRow[]> {
		return this.bankImportService.findDoubtfulRows(account.id, importId);
	}

	@Get(':importId/decided-rows')
	async findDecidedRows(
		@Param('importId', UUID_PIPE) importId: string,
		@CurrentAccount() account: Account,
	): Promise<BankImportDecidedRow[]> {
		return this.bankImportService.findDecidedRows(account.id, importId);
	}

	@Post(':importId/doubtful-rows/:rowId/resolve')
	@HttpCode(200)
	async resolveDoubtfulRow(
		@Param('importId', UUID_PIPE) importId: string,
		@Param('rowId', UUID_PIPE) rowId: string,
		@Body(new ZodValidationPipe(resolveBankImportDoubtfulRowRequestSchema))
		body: ResolveBankImportDoubtfulRowRequest,
		@CurrentAccount() account: Account,
	): Promise<BankImportSummary> {
		return this.existingImports.resolveDoubtfulRow(account.id, importId, rowId, body);
	}

	@Get(':importId/never-sent-rows')
	async findNeverSentRows(
		@Param('importId', UUID_PIPE) importId: string,
		@CurrentAccount() account: Account,
	): Promise<BankImportNeverSentRow[]> {
		return this.bankImportService.findNeverSentRows(account.id, importId);
	}

	@Post(':importId/never-sent-rows/add')
	@HttpCode(200)
	async addNeverSentRows(
		@Param('importId', UUID_PIPE) importId: string,
		@Body(new ZodValidationPipe(addBankImportNeverSentRowsRequestSchema))
		body: AddBankImportNeverSentRowsRequest,
		@CurrentAccount() account: Account,
	): Promise<BankImportSummary> {
		return this.existingImports.addNeverSentRows(account.id, importId, body.rowIds);
	}

	@Delete(':importId')
	@HttpCode(204)
	async remove(@Param('importId', UUID_PIPE) importId: string, @CurrentAccount() account: Account): Promise<void> {
		await this.existingImports.remove(account.id, importId);
	}
}

function parseDrop(
	files: {buffer: Buffer}[] | undefined,
	bankAccountId: unknown,
	accountChoices: unknown,
	bankField: unknown,
): {files: Buffer[]; request: BankImportRequest} {
	if (!Array.isArray(files) || files.length === 0) throw invalidRequest([{field: 'files', rule: NO_FILES}]);
	const bankId = parseBankId(bankField);
	if (bankAccountId !== undefined && !isUuid(bankAccountId)) {
		throw invalidRequest([{field: BANK_IMPORT_ACCOUNT_FIELD, rule: INVALID_ACCOUNT_ID}]);
	}
	if (bankAccountId !== undefined && accountChoices !== undefined) {
		throw invalidRequest([{field: BANK_IMPORT_ACCOUNT_CHOICES_FIELD, rule: ACCOUNT_FIELDS_COMBINED}]);
	}
	const buffers = files.map(({buffer}) => buffer);
	if (accountChoices !== undefined) {
		return {files: buffers, request: {accountChoices: parseAccountChoices(accountChoices), bankId}};
	}
	return {files: buffers, request: {bankAccountId: bankAccountId ?? null, bankId}};
}

function parseBankId(value: unknown): string | null {
	if (value === undefined) return null;
	if (typeof value !== 'string' || !isPickableBankId(value)) {
		throw invalidRequest([{field: BANK_IMPORT_BANK_FIELD, rule: INVALID_BANK_ID}]);
	}
	return value;
}

function parseAccountChoices(value: unknown): AccountChoices {
	let parsed: unknown;
	try {
		parsed = typeof value === 'string' ? JSON.parse(value) : null;
	} catch {
		parsed = null;
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new BankImportRefusalError('target_account_mismatch');
	}
	const choices = new Map<string, string>();
	for (const [key, choice] of Object.entries(parsed)) {
		if (typeof choice !== 'string' || !(choice === ACCOUNT_CHOICE_NEW || isUuid(choice))) {
			throw new BankImportRefusalError('target_account_mismatch');
		}
		choices.set(key, choice);
	}
	return choices;
}
