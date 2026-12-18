import {BadRequestException, ConflictException, Injectable, Logger, NotFoundException} from '@nestjs/common';
import type {
	BankImportBanks,
	BankImportCorrectedLayoutProposal,
	BankImportLayoutColumn,
	BankImportLayoutMapping,
	BankImportLayoutPreview,
	BankImportLayoutPreviewRow,
	BankImportLayoutProposal as BankImportLayoutProposalResponse,
	BankImportLayout as BankImportLayoutResponse,
	ConfirmBankImportLayoutProposalRequest,
	CorrectBankImportLayoutProposalRequest,
} from '@wisp/contracts';
import {
	BANK_IMPORT_CURRENCIES,
	BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY,
	bankNameKey,
	bankNameSpelling,
} from '@wisp/contracts';
import {createHash, randomUUID} from 'node:crypto';
import {DataSource, EntityManager, In, MoreThan, Not} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {identityBankName, nameBankIdentity, namedBankIdentities} from '@modules/banking/bank-identity';
import {
	BANK_CONNECTION_PROVIDERS,
	DESTRUCTIVE_CONNECTION_STATUSES,
} from '@modules/banking/services/banking-sync.constants';

import {BankImportLayoutProposal, LayoutProposalStatus} from './bank-import-layout-proposal.entity';
import {BankImportLayout, savedLayoutId} from './bank-import-layout.entity';
import {BankImportRefusalException} from './bank-import-refusal.exception';
import {LAYOUT_UNREADABLE, OTHER_LAYOUT_FILE, correctLayout} from './layout-correction';
import {recordLayoutMisses} from './layout-misses';
import {LayoutMapper, LayoutMapperError} from './mapper/layout-mapper';
import {LayoutAnswer, MAX_MAPPER_INPUT_BYTES, toMapperInput} from './mapper/layout-mapper.contract';
import {
	CsvByDirection,
	CsvLayout,
	MAX_SKIP_AFTER,
	MAX_SKIP_BEFORE,
	fitsLayoutHeader,
	validateCsvLayout,
} from './parsers/csv-layout';
import {CSV_LAYOUTS, NO_ACCOUNT_LAYOUT_BANKS, namesNoAccount} from './parsers/csv-layouts';
import {ISO_CURRENCY_CODES} from './parsers/currency-codes';
import {amountScale, formatUnits, parseDecimal} from './parsers/decimal';
import {FORMAT_BANKS, NormalizedRow, NormalizedStatement, STATEMENT_BANKS} from './parsers/parse-result';
import {MaskedTable} from './parsers/table-mask';
import {TableSample} from './parsers/table-sample';
import {ParseRunnerService} from './runner/parse-runner.service';

/** The codes a file or its owner may name: the active ISO 4217 ones, and the former ones the ECB has rates for. */
const IMPORT_CURRENCY_CODES: ReadonlySet<string> = new Set([...ISO_CURRENCY_CODES, ...BANK_IMPORT_CURRENCIES]);

export const PROPOSAL_LIFETIME_MS = 60 * 60 * 1000;
export const MAX_SAVED_LAYOUTS = 50;
/** A saved layout's JSON at most: an owner's 50 always fit one request to the parse child. */
export const MAX_SAVED_LAYOUT_BYTES = 16 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_BANK_NAME_LENGTH = 60;
const PREVIEW_FIRST_ROWS = 5;
const PREVIEW_LAST_ROWS = 2;
const PROPOSED_LAYOUT_ID = 'proposed';
const PROPOSED_BANK = 'Proposed';
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]+/g;

export const LAYOUT_PROPOSAL_NOT_FOUND = 'Preview not found.';
export const LAYOUT_PROPOSAL_CLOSED = 'This preview is no longer open.';
export const LAYOUT_PROPOSAL_PENDING = "Wisp hasn't worked out this file's columns yet.";
export const LAYOUT_PROPOSAL_UNUSABLE = "Wisp can't use this preview anymore. Work out the columns again.";
export const LAYOUT_NOT_FOUND = 'Layout not found.';
export const INVALID_BANK_NAME = 'Name the bank in 1 to 60 characters.';
export const INVALID_CURRENCY = 'Choose the currency of this file.';
export const CURRENCY_NOT_ASKED = 'This file states its currency.';
function assertOpenProposal(
	proposal: BankImportLayoutProposal,
): asserts proposal is BankImportLayoutProposal & {layout: CsvLayout} {
	if (proposal.status === 'proposed' && proposal.layout) return;
	throw new ConflictException(proposal.status === 'proposed' ? LAYOUT_PROPOSAL_PENDING : LAYOUT_PROPOSAL_CLOSED);
}
/** A bank whose built-in files name no account: a layout under its name would share its imported-files accounts. */
const reservedBankName = (bank: string) =>
	`${bank}'s own exports already import into your ${bank} accounts. Name this bank differently.`;

/**
 * Works out the columns of a file no reader claims, with one model call that sees only a masked sample, and keeps the
 * layouts owners confirm. A layout is offered only when it reads every row of the file.
 */
@Injectable()
export class BankImportLayoutService {
	private readonly logger = new Logger(BankImportLayoutService.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly parseRunner: ParseRunnerService,
		private readonly mapper: LayoutMapper,
		private readonly configurationService: ConfigurationService,
	) {}

	/**
	 * Never Revolut, whose own files already name their accounts' bank. Only names the proposal's layout can be confirmed
	 * under (`layoutBankRefusal`).
	 */
	async knownBanks(ownerId: Account['id'], proposalId: string): Promise<BankImportBanks> {
		const proposal = await this.dataSource
			.getRepository(BankImportLayoutProposal)
			.findOne({where: {id: proposalId, accountId: ownerId}});
		if (!proposal) throw new NotFoundException(LAYOUT_PROPOSAL_NOT_FOUND);
		assertOpenProposal(proposal);
		const {layout} = proposal;
		const [connections, layouts, fileAccounts] = await Promise.all([
			this.dataSource.getRepository(BankConnection).find({
				select: {aspspName: true},
				// Only a connection that holds bank data is the owner's bank: never a pending, cancelled or failed one.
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
		return {
			banks: [...identities]
				.map((identity) => spellings.get(identity) ?? identityBankName(identity)!)
				.filter((bank) => layoutBankName(bank) === bank && layoutBankRefusal(bank, layout) === null)
				.sort((left, right) => left.localeCompare(right, 'en', {sensitivity: 'base'})),
		};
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
		if (!result.affected) throw new NotFoundException(LAYOUT_NOT_FOUND);
	}

	/** Every model call counts against the owner's daily limit; a refusal before it does not. */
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
			if (error instanceof BankImportRefusalException) {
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
		// A layout skipping lines that look like rows would drop them from this file and every later one.
		if (
			sample.rowsAbove > 0 ||
			sample.rowsBelow > 0 ||
			sample.skipBefore > MAX_SKIP_BEFORE ||
			sample.skipAfter > MAX_SKIP_AFTER
		) {
			throw this.refuse('layout_not_mappable');
		}
		// Any answer for a header the layout cannot hold fails validation or saving, and a request this large is no bank
		// export.
		const input = toMapperInput(sample);
		if (
			(sample.header &&
				(!fitsLayoutHeader(sample.header) ||
					Buffer.byteLength(JSON.stringify(sample.header)) > MAX_SAVED_LAYOUT_BYTES)) ||
			Buffer.byteLength(JSON.stringify(input)) > MAX_MAPPER_INPUT_BYTES
		) {
			throw this.refuse('layout_not_mappable');
		}
		const owner = await this.dataSource.getRepository(Account).findOneByOrFail({id: ownerId});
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
		const defaultCurrency = owner.baseCurrency ?? 'EUR';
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
		return {
			id: proposal.id,
			expiresAt: proposal.expiresAt.toISOString(),
			bankName: bankNameOf(answer.bankName),
			currencyNeeded: built.currencyNeeded,
			defaultCurrency,
			mapping: mappingOf(validation.layout, sample.header),
			dateCheck: preview.dateCheck,
			preview: previewOf(preview.statements),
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
		if (hashFile(file) !== proposal.fileHash) throw new BadRequestException(OTHER_LAYOUT_FILE);
		const owner = await this.dataSource.getRepository(Account).findOneByOrFail({id: ownerId});
		const defaultCurrency = owner.baseCurrency ?? 'EUR';
		const corrected = correctLayout(proposal.layout, proposal.currencyNeeded, correction, defaultCurrency);
		const validation = validateCsvLayout(corrected.layout);
		if (!validation.ok) throw new BadRequestException(LAYOUT_UNREADABLE);
		const preview = await this.parseRunner.preview(file, validation.layout);
		if (!preview.ok) {
			if (preview.code === 'several_accounts' || preview.code === 'parse_timeout')
				throw this.refuse(preview.code);
			throw new BadRequestException(LAYOUT_UNREADABLE);
		}
		const saved = await this.dataSource.transaction(async (manager) => {
			const locked = await this.lockProposal(manager, ownerId, proposalId);
			await manager
				.getRepository(BankImportLayoutProposal)
				.update({id: locked.id}, {layout: validation.layout, currencyNeeded: corrected.currencyNeeded});
			return locked;
		});
		return {
			id: saved.id,
			expiresAt: saved.expiresAt.toISOString(),
			currencyNeeded: corrected.currencyNeeded,
			defaultCurrency,
			mapping: mappingOf(validation.layout, saved.headerCells),
			dateCheck: preview.dateCheck,
			preview: previewOf(preview.statements),
		};
	}

	async confirm(
		ownerId: Account['id'],
		proposalId: string,
		request: ConfirmBankImportLayoutProposalRequest,
	): Promise<BankImportLayoutResponse> {
		const bankName = typeof request.bankName === 'string' ? layoutBankName(request.bankName) : null;
		if (bankName === null) throw new BadRequestException(INVALID_BANK_NAME);
		// Revolut needs no layout, so it is refused before the proposal is read; the full check runs under the lock.
		const reserved = reservedBank(bankName);
		if (reserved) throw new BadRequestException(reservedBankName(reserved));
		return this.dataSource.transaction(async (manager) => {
			await lockOwner(manager, ownerId);
			const proposal = await this.lockProposal(manager, ownerId, proposalId);
			const refusal = layoutBankRefusal(bankName, proposal.layout);
			if (refusal) throw new BadRequestException(refusal);
			if (proposal.currencyNeeded) {
				if (typeof request.currency !== 'string' || !IMPORT_CURRENCY_CODES.has(request.currency)) {
					throw new BadRequestException(INVALID_CURRENCY);
				}
			} else if (request.currency !== undefined) {
				throw new BadRequestException(CURRENCY_NOT_ASKED);
			}
			const layouts = manager.getRepository(BankImportLayout);
			if ((await layouts.count({where: {accountId: ownerId}})) >= MAX_SAVED_LAYOUTS) {
				throw new BankImportRefusalException('layout_limit_reached');
			}
			const id = randomUUID();
			const validation = validateCsvLayout({
				...proposal.layout,
				id: savedLayoutId(id),
				bank: bankName,
				...(proposal.currencyNeeded ? {currency: {fixed: request.currency}} : {}),
			});
			// Only a layout stored by an older build of these checks gets here.
			if (!validation.ok) throw new ConflictException(LAYOUT_PROPOSAL_UNUSABLE);
			if (Buffer.byteLength(JSON.stringify(validation.layout)) > MAX_SAVED_LAYOUT_BYTES) {
				throw new BankImportRefusalException('layout_not_mappable');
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

	/**
	 * Records the proposal before the model is asked, under the owner's row lock, so two requests at once cannot both
	 * pass the daily limit.
	 */
	private reserve(
		ownerId: Account['id'],
		file: Buffer,
		sample: TableSample,
		bankId: string | null,
	): Promise<BankImportLayoutProposal> {
		return this.dataSource.transaction(async (manager) => {
			await lockOwner(manager, ownerId);
			const proposals = manager.getRepository(BankImportLayoutProposal);
			const since = new Date(Date.now() - DAY_MS);
			const recent = await proposals.find({
				select: {id: true, createdAt: true},
				where: {accountId: ownerId, createdAt: MoreThan(since)},
				order: {createdAt: 'ASC'},
			});
			if (recent.length >= BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY) {
				// The oldest of the day's calls leaves the window first.
				const retryAt = new Date(
					recent[recent.length - BANK_IMPORT_MAX_LAYOUT_PROPOSALS_PER_DAY].createdAt.getTime() + DAY_MS,
				);
				throw this.refuse('mapper_limit_reached', {retryAt: retryAt.toISOString()});
			}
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

	private async fail(
		proposal: BankImportLayoutProposal,
		code: 'mapper_unavailable' | 'layout_not_mappable' | 'several_accounts',
	): Promise<BankImportRefusalException> {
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

	/** A refusal of the proposal's one file, counted in the logs by its code alone. */
	private refuse(
		code: ConstructorParameters<typeof BankImportRefusalException>[0],
		extra: {retryAt?: string} = {},
	): BankImportRefusalException {
		this.logger.log(`Layout proposal refused: ${code}`);
		return new BankImportRefusalException(code, 1, undefined, undefined, extra.retryAt);
	}
}

function openProposal(proposal: BankImportLayoutProposal | null): BankImportLayoutProposal & {layout: CsvLayout} {
	if (!proposal) throw new NotFoundException(LAYOUT_PROPOSAL_NOT_FOUND);
	assertOpenProposal(proposal);
	if (proposal.expiresAt.getTime() <= Date.now()) throw new BankImportRefusalException('layout_proposal_expired');
	return proposal;
}

function hashFile(file: Buffer): string {
	return createHash('sha256').update(file).digest('hex');
}

async function lockOwner(manager: EntityManager, ownerId: Account['id']): Promise<void> {
	await manager.query('SELECT "id" FROM "accounts" WHERE "id" = $1 FOR UPDATE', [ownerId]);
}

function toLayoutResponse(row: BankImportLayout): BankImportLayoutResponse {
	return {id: row.id, bankName: row.bankName, createdAt: row.createdAt.toISOString()};
}

function layoutBankName(name: string): string | null {
	const written = name.replace(CONTROL_CHARACTERS, ' ').trim();
	return written && written.length <= MAX_BANK_NAME_LENGTH ? bankNameSpelling(written) : null;
}

function reservedBank(name: string): string | undefined {
	return STATEMENT_BANKS.find((bank) => reservationKey(bank) === reservationKey(name));
}

/** Compatibility forms count as the bank they spell, so full-width or ligature letters cannot take a reserved name. */
function reservationKey(name: string): string {
	return bankNameKey(name.normalize('NFKC'));
}

/**
 * Why a layout cannot be saved under the bank name (`layoutBankName` of it), null when it can: Revolut's files need
 * no layout, and a layout whose files name no account goes by its bank, so it cannot take the bank of a built-in one
 * that names none either.
 */
function layoutBankRefusal(bankName: string, layout: CsvLayout): string | null {
	const reserved =
		reservedBank(bankName) ??
		(namesNoAccount(layout)
			? NO_ACCOUNT_LAYOUT_BANKS.find((bank) => reservationKey(bank) === reservationKey(bankName))
			: undefined);
	return reserved ? reservedBankName(reserved) : null;
}

function bankNameOf(value: string | null): string | null {
	const name = value?.replace(CONTROL_CHARACTERS, ' ').trim().slice(0, MAX_BANK_NAME_LENGTH).trim();
	return name || null;
}

/** A masked IBAN, compact or in blocks of four: two letters, two digits and 11 to 30 letters or digits. */
const MASKED_IBAN = /^[Aa]{2}99[Aa9]{11,30}$/;
const MASKED_IBAN_IN_TEXT = /(?<![Aa9])[Aa]{2}99(?:(?: [Aa9]{4}){2,7}(?: [Aa9]{1,4})?|[Aa9]{11,30})(?![Aa9])/;
/** An old account number, digits only, which the reader leaves out of a counterparty account. */
const MASKED_ACCOUNT_NUMBER = /^9+$/;
const MASKED_BIC_AND_IBAN = /^[A9]{8}(?:[A9]{3})? [Aa]{2}99[Aa9]{11,30}$/;
const MASKED_DATE_WITHOUT_YEAR = /^9{1,2}[./-]9{1,2}\.?$/;

/**
 * The answer without the columns and line its values cannot fill, judged by the sample's masked shapes: an account
 * column whose values are not all IBANs (a sort code and account number, a card number), an account line without an
 * IBAN, a counterparty account column holding something other than IBANs and old account numbers, and a balance
 * column holding one value on every row (the balance when the file was made, not one after each row). Such a file
 * then names no account and is asked about by bank and currency, rather than refused. A non-IBAN account column is
 * still checked to hold one account (`oneAccountColumn` in `buildLayout`), so a file of several is refused.
 */
function withReadableAccounts(answer: LayoutAnswer, sample: TableSample): LayoutAnswer {
	const holds = (columns: number | {moneyIn: number; moneyOut: number}, fits: (shape: string) => boolean) =>
		(typeof columns === 'number' ? [columns] : [columns.moneyIn, columns.moneyOut]).every((column) =>
			(sample.masked.columns[column]?.shapes ?? []).every((shape) => shape === '' || fits(shape)),
		);
	const iban = (shape: string) => MASKED_IBAN.test(shape.replace(/ /g, ''));
	const {account, counterpartyAccount, balance} = answer;
	const accountReadable =
		account === null ||
		('column' in account
			? holds(account.column, iban)
			: !!sample.masked.linesAbove
					.find(({line}) => line === account.line)
					?.cells.some((cell) => MASKED_IBAN_IN_TEXT.test(cell)));
	const counterpartyReadable =
		counterpartyAccount === null ||
		holds(
			counterpartyAccount,
			(shape) =>
				iban(shape) || MASKED_ACCOUNT_NUMBER.test(shape.replace(/ /g, '')) || MASKED_BIC_AND_IBAN.test(shape),
		);
	return {
		...answer,
		account: accountReadable ? account : null,
		counterpartyAccount: counterpartyReadable ? counterpartyAccount : null,
		balance: balance && sample.masked.columns[balance.column]?.sameValue ? null : balance,
	};
}

/**
 * Currency symbols that name one currency each. `$`, `¥`, `kr` and the like are shared by several and name none;
 * letter symbols count only where the model sees them as written (a header cell), as masking hides them elsewhere.
 */
const CURRENCY_SYMBOLS: ReadonlyMap<string, string> = new Map([
	['€', 'EUR'],
	['£', 'GBP'],
	['zł', 'PLN'],
	['Kč', 'CZK'],
	['Ft', 'HUF'],
	['₹', 'INR'],
	['₺', 'TRY'],
	['₽', 'RUB'],
	['₴', 'UAH'],
	['₪', 'ILS'],
	['₦', 'NGN'],
	['₫', 'VND'],
	['฿', 'THB'],
	['₸', 'KZT'],
	['₾', 'GEL'],
	['₼', 'AZN'],
]);

function currencyShown(code: string, masked: MaskedTable): boolean {
	const sent = [
		...(masked.header ?? []),
		...masked.linesAbove.flatMap(({cells}) => cells),
		...masked.rows.flat(),
		...masked.linesBelow.flat(),
		...masked.columns.flatMap(({shapes}) => shapes),
	];
	const tokens = [
		code,
		...[...CURRENCY_SYMBOLS].filter(([, symbolCode]) => symbolCode === code).map(([symbol]) => symbol),
	];
	return tokens.some((token) => {
		const word = new RegExp(`(?<!\\p{L})${token}(?!\\p{L})`, 'u');
		return sent.some((cell) => word.test(cell));
	});
}

export function buildLayout(
	proposed: LayoutAnswer,
	sample: TableSample,
	defaultCurrency: string,
): {layout: unknown; currencyNeeded: boolean} | null {
	const {shape} = sample;
	const answer = withReadableAccounts(proposed, sample);
	if (answer.currency && 'code' in answer.currency && !IMPORT_CURRENCY_CODES.has(answer.currency.code)) return null;
	// A code the file never showed the model is a guess: the owner picks the currency instead.
	if (answer.currency && 'code' in answer.currency && !currencyShown(answer.currency.code, sample.masked)) {
		answer.currency = null;
	}
	const datesWithoutYear = sample.masked.columns[answer.bookingDate]?.shapes.some((dateShape) =>
		MASKED_DATE_WITHOUT_YEAR.test(dateShape),
	);
	const dates =
		datesWithoutYear && answer.transactionDate !== null
			? {bookingDate: answer.transactionDate, yearlessSettlementDate: answer.bookingDate}
			: {
					bookingDate: answer.bookingDate,
					...(answer.transactionDate === null ? {} : {transactionDate: answer.transactionDate}),
				};
	return {
		currencyNeeded: answer.currency === null,
		layout: {
			id: PROPOSED_LAYOUT_ID,
			bank: PROPOSED_BANK,
			recognize: sample.header ? {header: sample.header} : {columnCount: sample.columnCount},
			...(shape.source === 'xlsx'
				? {source: 'xlsx'}
				: {delimiter: shape.delimiter, quote: shape.quote, encoding: shape.encoding}),
			...(sample.skipBefore > 0 ? {skipBefore: sample.skipBefore} : {}),
			...(sample.skipAfter > 0 ? {skipAfter: sample.skipAfter} : {}),
			decimalMark: answer.decimalMark,
			amountStyle: {thousandsSeparator: answer.thousandsSeparator},
			dateFormat: answer.dateFormat,
			...(answer.account && 'column' in answer.account ? {accountIban: answer.account.column} : {}),
			...(answer.account && 'line' in answer.account ? {accountIbanLine: answer.account.line} : {}),
			// An account column left out for holding no IBAN still checks that a later file names one account.
			...(!answer.account && proposed.account && 'column' in proposed.account
				? {oneAccountColumn: proposed.account.column}
				: {}),
			currency: layoutCurrency(answer.currency, defaultCurrency),
			...dates,
			...(answer.valueDate === null ? {} : {valueDate: answer.valueDate}),
			amount: layoutAmount(answer.amount),
			...(answer.balance ? {balance: answer.balance} : {}),
			...(answer.counterpartyName === null ? {} : {counterpartyName: answer.counterpartyName}),
			...(answer.counterpartyAccount === null ? {} : {counterpartyIban: answer.counterpartyAccount}),
			...(answer.pending === null ? {} : {pendingColumn: answer.pending}),
			description: answer.description,
			// Where a layout can't join spilled text, its rows stay too wide to read.
			...(sample.textSpills &&
			answer.amount.kind !== 'debitCredit' &&
			answer.description.includes(sample.columnCount - 1)
				? {textSpills: true}
				: {}),
			...(sample.continuationColumn === null ? {} : {continuationColumn: sample.continuationColumn}),
		},
	};
}

function layoutCurrency(currency: LayoutAnswer['currency'], defaultCurrency: string) {
	if (currency === null) return {fixed: defaultCurrency};
	if ('code' in currency) return {fixed: currency.code};
	return {column: currency.column};
}

function layoutAmount(amount: LayoutAnswer['amount']) {
	if (amount.kind === 'signed' || amount.kind === 'positiveOut') return amount;
	if (amount.kind === 'direction') {
		return {
			kind: 'direction',
			column: amount.column,
			directionColumn: amount.directionColumn,
			debit: amount.moneyOut,
			credit: amount.moneyIn,
		};
	}
	return {kind: 'debitCredit', debitColumn: amount.moneyOutColumn, creditColumn: amount.moneyInColumn};
}

export function mappingOf(layout: CsvLayout, header: readonly string[] | null): BankImportLayoutMapping {
	const columns: BankImportLayoutColumn[] = [];
	const add = (field: BankImportLayoutColumn['field'], column: number | undefined) => {
		if (column !== undefined) columns.push({field, column: column + 1, header: header?.[column] || null});
	};
	const addByDirection = (field: BankImportLayoutColumn['field'], column: number | CsvByDirection | undefined) => {
		if (typeof column !== 'object') return add(field, column);
		for (const onlyFor of ['moneyIn', 'moneyOut'] as const) {
			columns.push({field, column: column[onlyFor] + 1, header: header?.[column[onlyFor]] || null, onlyFor});
		}
	};
	add('date', layout.bookingDate);
	add('transactionDate', layout.transactionDate);
	add('valueDate', layout.valueDate);
	add('settlementDate', layout.yearlessSettlementDate);
	const {amount} = layout;
	if (amount.kind === 'debitCredit') {
		add('moneyOut', amount.debitColumn);
		add('moneyIn', amount.creditColumn);
	} else {
		add('amount', amount.column);
		if (amount.kind === 'direction') add('direction', amount.directionColumn);
	}
	add('balance', layout.balance?.column);
	if ('column' in layout.currency) add('currency', layout.currency.column);
	add('account', layout.accountIban);
	addByDirection('counterparty', layout.counterpartyName);
	addByDirection('counterpartyAccount', layout.counterpartyIban);
	for (const column of layout.description) add('description', column);
	add('pending', layout.pendingColumn);
	return {
		columns,
		amount: amount.kind,
		direction: amount.kind === 'direction' ? {moneyOut: amount.debit, moneyIn: amount.credit} : null,
		balance: layout.balance?.when ?? null,
		accountLine: layout.accountIbanLine === undefined ? null : layout.accountIbanLine + 1,
		dateFormat: layout.dateFormat,
	};
}

export function previewOf(statements: readonly NormalizedStatement[]): BankImportLayoutPreview {
	return previewOfRows(
		statements.flatMap((statement) => statement.rows),
		[...new Set(statements.flatMap(({accountIban}) => (accountIban ? [accountIban] : [])))],
	);
}

export function previewOfRows(rows: readonly NormalizedRow[], accounts: string[]): BankImportLayoutPreview {
	const dates = rows.flatMap((row) => {
		const date = dayOf(row);
		return date ? [date] : [];
	});
	dates.sort();
	const totals = new Map<string, {moneyIn: bigint; moneyOut: bigint; scale: number}>();
	for (const row of rows) {
		const amount = parseDecimal(row.amount, '.')!;
		const total = totals.get(row.currency) ?? {moneyIn: 0n, moneyOut: 0n, scale: 2};
		if (amount.units < 0n) total.moneyOut -= amount.units;
		else total.moneyIn += amount.units;
		total.scale = amountScale({units: 0n, scale: total.scale}, amount);
		totals.set(row.currency, total);
	}
	return {
		rowCount: rows.length,
		dateFrom: dates[0] ?? null,
		dateTo: dates.at(-1) ?? null,
		firstRows: rows.slice(0, PREVIEW_FIRST_ROWS).map(previewRow),
		lastRows: rows.slice(Math.max(PREVIEW_FIRST_ROWS, rows.length - PREVIEW_LAST_ROWS)).map(previewRow),
		totals: [...totals.entries()].map(([currency, {moneyIn, moneyOut, scale}]) => ({
			currency,
			moneyIn: formatUnits(moneyIn, scale),
			moneyOut: formatUnits(moneyOut, scale),
		})),
		accounts,
	};
}

function dayOf(row: NormalizedRow): string | null {
	return row.bookingDate ?? row.valueDate ?? row.transactionDate;
}

export function previewRow(row: NormalizedRow): BankImportLayoutPreviewRow {
	return {
		date: dayOf(row),
		amount: row.amount,
		currency: row.currency,
		counterparty: row.counterpartyName,
		description: row.description,
		balanceAfter: row.balanceAfter,
	};
}
