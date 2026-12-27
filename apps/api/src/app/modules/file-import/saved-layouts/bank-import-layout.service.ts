import {Injectable, Logger} from '@nestjs/common';
import type {
	BankImportBanks,
	BankImportCorrectedLayoutProposal,
	BankImportLayoutProposal as BankImportLayoutProposalResponse,
	BankImportLayout as BankImportLayoutResponse,
	ConfirmBankImportLayoutProposalRequest,
	CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY, bankNameSpelling} from '@wisp/contracts';
import {createHash, randomUUID} from 'node:crypto';
import {DataSource, EntityManager, In, Not} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {invalidRequest} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {identityBankName, nameBankIdentity, namedBankIdentities} from '@modules/banking/bank-identity';
import {BANK_CONNECTION_PROVIDERS, DESTRUCTIVE_CONNECTION_STATUSES} from '@modules/banking/banking-sync.constants';

import {BankImportRefusalError} from '../bank-import-refusal.error';
import {dailyLimitRetryAt, lockOwner} from '../daily-limit';
import {FORMAT_BANKS} from '../parsers/parse-result';
import {
	CsvLayout,
	MAX_SKIP_AFTER,
	MAX_SKIP_BEFORE,
	fitsLayoutHeader,
	validateCsvLayout,
} from '../parsers/tables/csv-layout';
import {CSV_LAYOUTS} from '../parsers/tables/csv-layouts';
import {TableSample} from '../parsers/tables/table-sample';
import {ParseRunnerService} from '../runner/parse-runner.service';
import {BankImportLayoutProposal, LayoutProposalStatus} from './bank-import-layout-proposal.entity';
import {BankImportLayoutRefusalError} from './bank-import-layout-refusal.error';
import {BankImportLayout, savedLayoutId} from './bank-import-layout.entity';
import {bankNameOf, layoutBankName, reservedBank, reservedLayoutBank} from './bank-names';
import {correctLayout} from './layout-correction';
import {IMPORT_CURRENCY_CODES, buildLayout} from './layout-from-answer';
import {recordLayoutMisses} from './layout-misses';
import {fileColumnsOf, layoutVersion, proposalView} from './layout-preview';
import {LayoutMapper, LayoutMapperError} from './mapper/layout-mapper';
import {LayoutAnswer, MAX_MAPPER_INPUT_BYTES, toMapperInput} from './mapper/layout-mapper.contract';

const PROPOSAL_LIFETIME_MS = 60 * 60 * 1000;
export const MAX_SAVED_LAYOUTS = 50;
export const MAX_SAVED_LAYOUT_BYTES = 16 * 1024;

function assertOpenProposal(
	proposal: BankImportLayoutProposal,
): asserts proposal is BankImportLayoutProposal & {layout: CsvLayout} {
	if (proposal.status === 'proposed' && proposal.layout) return;
	throw new BankImportLayoutRefusalError(409, proposal.status === 'proposed' ? 'preview_pending' : 'preview_closed');
}

@Injectable()
export class BankImportLayoutService {
	private readonly logger = new Logger(BankImportLayoutService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly parseRunner: ParseRunnerService,
		private readonly mapper: LayoutMapper,
		private readonly configurationService: ConfigurationService,
	) {}

	async knownBanks(ownerId: Account['id'], proposalId: string): Promise<BankImportBanks> {
		const proposal = await this.dataSource
			.getRepository(BankImportLayoutProposal)
			.findOne({where: {id: proposalId, accountId: ownerId}});
		if (!proposal) throw new BankImportLayoutRefusalError(404, 'preview_not_found');
		assertOpenProposal(proposal);
		return {banks: await this.banksFor(ownerId, proposal.layout)};
	}

	private async banksFor(ownerId: Account['id'], layout: CsvLayout): Promise<string[]> {
		const [connections, layouts, fileAccounts] = await Promise.all([
			this.dataSource.getRepository(BankConnection).find({
				select: {aspspName: true},
				where: {
					accountId: ownerId,
					provider: Not(BANK_CONNECTION_PROVIDERS.FILE),
					status: In([...DESTRUCTIVE_CONNECTION_STATUSES]),
				},
			}),
			this.dataSource
				.getRepository(BankImportLayout)
				.find({select: {bankName: true}, where: {accountId: ownerId}}),
			this.dataSource.getRepository(BankAccount).find({
				select: {bankIdentity: true, bankName: true},
				where: {
					bankConnection: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
					bankIdentity: namedBankIdentities(),
				},
			}),
		]);
		const owned = [...connections.map(({aspspName}) => aspspName), ...layouts.map(({bankName}) => bankName)];
		const spellings = new Map<string, string>();
		for (const bank of [
			...owned,
			...Object.values(FORMAT_BANKS),
			...CSV_LAYOUTS.map((layout) => layout.bank),
			...fileAccounts.flatMap(({bankName}) => bankName ?? []),
		]) {
			const name = bankNameSpelling(bank);
			if (name && !spellings.has(nameBankIdentity(name))) spellings.set(nameBankIdentity(name), name);
		}
		const identities = new Set([
			...owned.filter((bank) => bank.trim()).map(nameBankIdentity),
			...fileAccounts.flatMap(({bankIdentity}) =>
				identityBankName(bankIdentity) === null ? [] : [bankIdentity!],
			),
		]);
		return [...identities]
			.map((identity) => spellings.get(identity) ?? identityBankName(identity)!)
			.filter((bank) => layoutBankName(bank) === bank && reservedLayoutBank(bank, layout) === undefined)
			.sort((left, right) => left.localeCompare(right, 'en', {sensitivity: 'base'}));
	}

	mapperEnabled(): boolean {
		return this.configurationService.get('FILE_IMPORT_MAPPER_ENABLED') === true;
	}

	async ownedLayouts(ownerId: Account['id']): Promise<CsvLayout[]> {
		const rows = await this.dataSource.getRepository(BankImportLayout).find({
			where: {accountId: ownerId},
			order: {createdAt: 'DESC', id: 'DESC'},
			take: MAX_SAVED_LAYOUTS,
		});
		return rows.flatMap((row) => {
			const validation = validateCsvLayout(row.layout);
			const fits =
				validation.ok &&
				validation.layout.id === savedLayoutId(row.id) &&
				validation.layout.bank === row.bankName;
			return fits ? [validation.layout] : [];
		});
	}

	async findLayouts(ownerId: Account['id']): Promise<BankImportLayoutResponse[]> {
		const rows = await this.dataSource.getRepository(BankImportLayout).find({
			where: {accountId: ownerId},
			order: {createdAt: 'DESC', id: 'DESC'},
		});
		return rows.map(toLayoutResponse);
	}

	async removeLayout(ownerId: Account['id'], layoutId: string): Promise<void> {
		const result = await this.dataSource.getRepository(BankImportLayout).delete({id: layoutId, accountId: ownerId});
		if (!result.affected) throw new BankImportLayoutRefusalError(404, 'layout_not_found');
	}

	async propose(
		ownerId: Account['id'],
		file: Buffer,
		bankId: string | null = null,
	): Promise<BankImportLayoutProposalResponse> {
		try {
			const proposal = await this.proposeLayout(ownerId, file, bankId);
			await recordLayoutMisses(this.dataSource.manager, ownerId, bankId, [
				{outcome: 'mapper', refusalCode: null},
			]);
			return proposal;
		} catch (error) {
			if (error instanceof BankImportRefusalError) {
				await recordLayoutMisses(this.dataSource.manager, ownerId, bankId, [
					{outcome: 'mapper', refusalCode: error.code},
				]);
			}
			throw error;
		}
	}

	private async proposeLayout(
		ownerId: Account['id'],
		file: Buffer,
		bankId: string | null,
	): Promise<BankImportLayoutProposalResponse> {
		if (!this.mapperEnabled()) throw this.refuse('mapper_unavailable');
		const sampled = await this.parseRunner.sample(file);
		if (!sampled.ok) throw this.refuse(sampled.code);
		const {sample} = sampled;
		if (sample.endsInCutRow) throw this.refuse('parse_failed');
		if (
			sample.rowsAbove > 0 ||
			sample.rowsBelow > 0 ||
			sample.skipBefore > MAX_SKIP_BEFORE ||
			sample.skipAfter > MAX_SKIP_AFTER
		) {
			throw this.refuse('layout_not_mappable');
		}
		const input = toMapperInput(sample);
		if (
			(sample.header &&
				(!fitsLayoutHeader(sample.header) ||
					Buffer.byteLength(JSON.stringify(sample.header)) > MAX_SAVED_LAYOUT_BYTES)) ||
			Buffer.byteLength(JSON.stringify(input)) > MAX_MAPPER_INPUT_BYTES
		) {
			throw this.refuse('layout_not_mappable');
		}
		const defaultCurrency = await this.defaultCurrency(ownerId);
		const proposal = await this.reserve(ownerId, file, sample, bankId);

		let answer: LayoutAnswer;
		try {
			answer = await this.mapper.mapLayout(input, ownerId);
		} catch (error) {
			const code =
				error instanceof LayoutMapperError && error.reason === 'invalid'
					? 'layout_not_mappable'
					: 'mapper_unavailable';
			throw await this.fail(proposal, code);
		}
		const built = buildLayout(answer, sample, defaultCurrency);
		const validation = built && validateCsvLayout(built.layout);
		if (!built || !validation?.ok) throw await this.fail(proposal, 'layout_not_mappable');
		const preview = await this.parseRunner.preview(file, validation.layout);
		if (!preview.ok) {
			throw await this.fail(proposal, preview.code === 'several_accounts' ? preview.code : 'layout_not_mappable');
		}

		await this.dataSource
			.getRepository(BankImportLayoutProposal)
			.update(
				{id: proposal.id, accountId: ownerId},
				{layout: validation.layout, currencyNeeded: built.currencyNeeded},
			);
		const {id, expiresAt, ...view} = proposalView(
			proposal,
			validation.layout,
			sample.header,
			built.currencyNeeded,
			defaultCurrency,
			preview,
		);
		return {
			id,
			expiresAt,
			bankName: bankNameOf(answer.bankName),
			banks: await this.banksFor(ownerId, validation.layout),
			fileColumns: fileColumnsOf(validation.layout, sample),
			...view,
		};
	}

	async correct(
		ownerId: Account['id'],
		proposalId: string,
		file: Buffer,
		correction: CorrectBankImportLayoutProposalRequest,
	): Promise<BankImportCorrectedLayoutProposal> {
		const proposal = openProposal(
			await this.dataSource
				.getRepository(BankImportLayoutProposal)
				.findOne({where: {id: proposalId, accountId: ownerId}}),
		);
		if (hashFile(file) !== proposal.fileHash) throw new BankImportLayoutRefusalError(400, 'other_file');
		const defaultCurrency = await this.defaultCurrency(ownerId);
		const corrected = correctLayout(proposal.layout, proposal.currencyNeeded, correction, defaultCurrency);
		const validation = validateCsvLayout(corrected.layout);
		if (!validation.ok) throw new BankImportLayoutRefusalError(400, 'layout_unreadable');
		const preview = await this.parseRunner.preview(file, validation.layout);
		if (!preview.ok) {
			if (preview.code === 'several_accounts' || preview.code === 'parse_timeout')
				throw this.refuse(preview.code);
			throw new BankImportLayoutRefusalError(400, 'layout_unreadable');
		}
		const saved = await this.dataSource.transaction(async (manager) => {
			const locked = await this.lockProposal(manager, ownerId, proposalId);
			await manager
				.getRepository(BankImportLayoutProposal)
				.update({id: locked.id}, {layout: validation.layout, currencyNeeded: corrected.currencyNeeded});
			return locked;
		});
		return proposalView(
			saved,
			validation.layout,
			saved.headerCells,
			corrected.currencyNeeded,
			defaultCurrency,
			preview,
		);
	}

	async confirm(
		ownerId: Account['id'],
		proposalId: string,
		request: ConfirmBankImportLayoutProposalRequest,
	): Promise<BankImportLayoutResponse> {
		const {bankName} = request;
		const reserved = reservedBank(bankName);
		if (reserved) throw new BankImportLayoutRefusalError(400, 'bank_name_reserved', {bank: reserved});
		return this.dataSource.transaction(async (manager) => {
			await lockOwner(manager, ownerId);
			const proposal = await this.lockProposal(manager, ownerId, proposalId);
			if (
				request.version !== undefined &&
				request.version !== layoutVersion(proposal.layout, proposal.currencyNeeded)
			)
				throw new BankImportLayoutRefusalError(409, 'preview_changed');
			const reservedForLayout = reservedLayoutBank(bankName, proposal.layout);
			if (reservedForLayout)
				throw new BankImportLayoutRefusalError(400, 'bank_name_reserved', {bank: reservedForLayout});
			if (proposal.currencyNeeded) {
				if (request.currency === undefined) throw new BankImportLayoutRefusalError(400, 'currency_needed');
				if (!IMPORT_CURRENCY_CODES.has(request.currency))
					throw invalidRequest([
						{field: 'currency', rule: 'Must be a currency in use, or one with exchange rates.'},
					]);
			} else if (request.currency !== undefined) {
				throw invalidRequest([
					{field: 'currency', rule: 'Leave out the currency, because this file states it.'},
				]);
			}
			const layouts = manager.getRepository(BankImportLayout);
			if ((await layouts.count({where: {accountId: ownerId}})) >= MAX_SAVED_LAYOUTS) {
				throw new BankImportRefusalError('layout_limit_reached');
			}
			const id = randomUUID();
			const validation = validateCsvLayout({
				...proposal.layout,
				id: savedLayoutId(id),
				bank: bankName,
				...(proposal.currencyNeeded ? {currency: {fixed: request.currency}} : {}),
			});
			if (!validation.ok) throw new BankImportLayoutRefusalError(409, 'preview_unusable');
			if (Buffer.byteLength(JSON.stringify(validation.layout)) > MAX_SAVED_LAYOUT_BYTES) {
				throw new BankImportRefusalError('layout_not_mappable');
			}
			const saved = await layouts.save(
				layouts.create({id, accountId: ownerId, layout: validation.layout, bankName, bankId: proposal.bankId}),
			);
			await manager.getRepository(BankImportLayoutProposal).update({id: proposal.id}, {status: 'confirmed'});
			return toLayoutResponse(saved);
		});
	}

	async reject(ownerId: Account['id'], proposalId: string): Promise<void> {
		await this.dataSource.transaction(async (manager) => {
			const proposal = await this.lockProposal(manager, ownerId, proposalId);
			await manager.getRepository(BankImportLayoutProposal).update({id: proposal.id}, {status: 'rejected'});
		});
	}

	private reserve(
		ownerId: Account['id'],
		file: Buffer,
		sample: TableSample,
		bankId: string | null,
	): Promise<BankImportLayoutProposal> {
		return this.dataSource.transaction(async (manager) => {
			const retryAt = await dailyLimitRetryAt(
				manager,
				BankImportLayoutProposal,
				ownerId,
				BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY,
			);
			if (retryAt) throw this.refuse('mapper_limit_reached', {retryAt: retryAt.toISOString()});
			const proposals = manager.getRepository(BankImportLayoutProposal);
			const now = new Date();
			return proposals.save(
				proposals.create({
					accountId: ownerId,
					fileHash: hashFile(file),
					status: 'proposed' satisfies LayoutProposalStatus,
					failureCode: null,
					headerCells: sample.header,
					columnShapes: sample.masked.columnShapes,
					layout: null,
					currencyNeeded: false,
					bankId,
					expiresAt: new Date(now.getTime() + PROPOSAL_LIFETIME_MS),
				}),
			);
		});
	}

	private async defaultCurrency(ownerId: Account['id']): Promise<string> {
		const owner = await this.dataSource
			.getRepository(Account)
			.findOneOrFail({select: {id: true, baseCurrency: true}, where: {id: ownerId}});
		return owner.baseCurrency ?? 'EUR';
	}

	private async fail(
		proposal: BankImportLayoutProposal,
		code: 'mapper_unavailable' | 'layout_not_mappable' | 'several_accounts',
	): Promise<BankImportRefusalError> {
		await this.dataSource
			.getRepository(BankImportLayoutProposal)
			.update({id: proposal.id, accountId: proposal.accountId}, {status: 'failed', failureCode: code});
		return this.refuse(code);
	}

	private async lockProposal(
		manager: EntityManager,
		ownerId: Account['id'],
		proposalId: string,
	): Promise<BankImportLayoutProposal & {layout: CsvLayout}> {
		return openProposal(
			await manager.getRepository(BankImportLayoutProposal).findOne({
				where: {id: proposalId, accountId: ownerId},
				lock: {mode: 'pessimistic_write'},
			}),
		);
	}

	private refuse(
		code: ConstructorParameters<typeof BankImportRefusalError>[0],
		extra: {retryAt?: string} = {},
	): BankImportRefusalError {
		this.logger.log(`Layout proposal refused: ${code}`);
		return new BankImportRefusalError(code, 1, undefined, undefined, extra.retryAt);
	}
}

function openProposal(proposal: BankImportLayoutProposal | null): BankImportLayoutProposal & {layout: CsvLayout} {
	if (!proposal) throw new BankImportLayoutRefusalError(404, 'preview_not_found');
	assertOpenProposal(proposal);
	if (proposal.expiresAt.getTime() <= Date.now()) throw new BankImportRefusalError('layout_proposal_expired');
	return proposal;
}

function hashFile(file: Buffer): string {
	return createHash('sha256').update(file).digest('hex');
}

function toLayoutResponse(row: BankImportLayout): BankImportLayoutResponse {
	return {id: row.id, bankName: row.bankName, createdAt: row.createdAt.toISOString()};
}
