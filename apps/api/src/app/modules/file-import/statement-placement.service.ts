import {Injectable} from '@nestjs/common';
import type {BankImportAccountCandidate, BankImportAccountQuestion, BankImportLayoutPreview} from '@wisp/contracts';
import {BANK_IMPORT_MAX_IMPORTED_ACCOUNTS, UNKNOWN_BANK, bankNameKey} from '@wisp/contracts';
import {DataSource, EntityManager, In, Not} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {accountBank, differentBanks, fileAccountBank, fileBankAccountId} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '@modules/banking/banking-sync.constants';
import {fileAccountProviderId, fileIdentificationHash} from '@modules/banking/connections/file-connection';
import {isIbanIdentificationHash, verifyIbanAgainstIdentificationHash} from '@modules/banking/own-transfer/iban';
import type {
	AccountHistoryWrite,
	AccountHistoryWriteLocks,
} from '@modules/banking/transactions/account-history-writer.service';
import {createOwnerScopedQuery} from '@modules/banking/transactions/bank-transaction-filters';
import {MatchSituation, matchDay, matchFor} from '@modules/banking/transactions/bank-transaction-matcher';

import {AccountRows, BankEvidence, groupByAccount} from './account-rows';
import {previewOfRows, previewRow} from './bank-import-layout.service';
import {BankImportRefusalError} from './bank-import-refusal.error';
import {importRequestError} from './bank-import-request.error';
import {findMatchCandidates} from './match-candidates';
import {NormalizedRow, NormalizedStatement} from './parsers/parse-result';
import {toMatchRow} from './statement-chain';

const PREVIEW_ROWS_PER_FILE = 2;
const MAX_PREVIEW_ROWS = 10;
// apps/api/docs/file-import.md, "Which account": a guessed account must match at least half of its overlapping rows,
// once 5 overlap.
const UNCONFIRMED_ACCOUNT_MIN_OVERLAP_ROWS = 5;
const UNCONFIRMED_ACCOUNT_MIN_MATCH_SHARE = {numerator: 1, denominator: 2} as const;

export const ACCOUNT_CHOICE_NEW = 'new';
export type AccountChoices = ReadonlyMap<string, string>;
export type PlacementRequest = {bankAccountId?: BankAccount['id'] | null; accountChoices?: AccountChoices};

export type ParsedStatements = {
	statements: readonly NormalizedStatement[];
	evidenceFiles: ReadonlyMap<NormalizedStatement, number>;
	learnedBanks: ReadonlyMap<string, string>;
	headerlessLayouts: ReadonlySet<string>;
};

type StatementPlacement = {rows: AccountRows; matching: MatchSituation};

type PlannedStatement = StatementPlacement & {account: BankAccount | null; filedUnder: AccountRows};

export type PlacementPlan = {
	ownerId: Account['id'];
	locks: AccountHistoryWriteLocks;
	statements: readonly PlannedStatement[];
	headerlessLayouts: ReadonlySet<string>;
};

type NewAccount = {
	key: string;
	name: string;
	providerAccountId: string;
	hashSeed: string;
	iban: string | null;
	currency: string;
};

export type PreviewedStatement = StatementPlacement & {bankEvidence: readonly BankEvidence[]} & (
		{account: BankAccount; newAccount: null} | {account: null; newAccount: NewAccount}
	);

export type PlacedStatement = StatementPlacement & {
	bankEvidence: readonly BankEvidence[];
	account: BankAccount;
	connection: BankConnection;
	created: boolean;
};

type NamedStatement = {rows: AccountRows; bankCodeHolders: BankAccount[]; bank: string | null};

type OpenQuestion = {
	rows: AccountRows;
	bank: string | null;
	ambiguous: boolean;
	first: BankAccount[];
	layoutPreview: BankImportLayoutPreview | null;
};

@Injectable()
export class StatementPlacementService {
	constructor(private readonly dataSource: DataSource) {}

	async plan(
		ownerId: Account['id'],
		{statements, evidenceFiles, learnedBanks, headerlessLayouts}: ParsedStatements,
		{bankAccountId = null, accountChoices = new Map()}: PlacementRequest = {},
	): Promise<PlacementPlan> {
		const accountRows = groupByAccount(statements, learnedBanks, evidenceFiles);
		const planned = bankAccountId
			? [await this.placeInNamedAccount(ownerId, bankAccountId, accountRows)]
			: await this.chooseAccounts(ownerId, accountRows, accountChoices, headerlessLayouts);
		const syncedConnectionIds = [
			...new Set(
				planned.flatMap(({account}) => (account && !isFileAccount(account) ? [account.bankConnection.id] : [])),
			),
		];
		if (syncedConnectionIds.length > 1) throw new BankImportRefusalError('multiple_bank_connections');
		const toFiles = planned.length === 0 || planned.some(({account}) => !account || isFileAccount(account));
		return {
			ownerId,
			locks: {syncedConnectionIds, ...(toFiles ? {fileConnection: 'create'} : {})},
			statements: planned,
			headerlessLayouts,
		};
	}

	preview(plan: PlacementPlan): Promise<PreviewedStatement[]> {
		return this.findAccounts(this.dataSource.manager, plan);
	}

	async place({manager, fileConnection}: AccountHistoryWrite, plan: PlacementPlan): Promise<PlacedStatement[]> {
		if (plan.locks.fileConnection && !fileConnection) throw importRequestError(409, 'import_not_saved');
		const found = await this.findAccounts(manager, {...plan, statements: await this.recheck(manager, plan)});
		const created = new Map<NewAccount['key'], BankAccount>();
		const placed: PlacedStatement[] = [];
		for (const {account, newAccount, ...statement} of found) {
			if (account) {
				placed.push({...statement, account, connection: account.bankConnection, created: false});
				continue;
			}
			const made = created.get(newAccount.key) ?? (await createAccount(manager, fileConnection!, newAccount));
			created.set(newAccount.key, made);
			placed.push({...statement, account: made, connection: fileConnection!, created: true});
		}
		return placed;
	}

	private async findAccounts(
		manager: EntityManager,
		{ownerId, statements, headerlessLayouts}: PlacementPlan,
	): Promise<PreviewedStatement[]> {
		const fileAccounts = await FileAccounts.load(
			manager,
			ownerId,
			statements.flatMap(({account, filedUnder}) => (account ? [] : [filedUnder.currency])),
		);
		const newAccounts = new Map<NewAccount['key'], NewAccount>();
		const found = statements.map(({rows, matching, account: planned, filedUnder}): PreviewedStatement => {
			const account = planned ?? fileAccounts.find(filedUnder);
			if (account) {
				const bankEvidence = evidenceOn(account, rows, headerlessLayouts);
				return {rows, matching, bankEvidence, account, newAccount: null};
			}
			const described = newAccountFor(filedUnder);
			const newAccount = newAccounts.get(described.key) ?? described;
			newAccounts.set(newAccount.key, newAccount);
			return {rows, matching, bankEvidence: rows.bankEvidence, account: null, newAccount};
		});
		refuseBankConflicts(found);
		await refusePastAccountLimit(manager, ownerId, newAccounts.size);
		return found;
	}

	private async recheck(manager: EntityManager, {ownerId, statements}: PlacementPlan): Promise<PlannedStatement[]> {
		const current = await findOwnedAccounts(
			manager,
			ownerId,
			statements.flatMap(({account}) => account?.id ?? []),
		);
		return statements.map((statement) => {
			const planned = statement.account;
			if (!planned) return statement;
			const account = current.get(planned.id);
			if (!account || account.bankConnection.id !== planned.bankConnection.id) {
				throw importRequestError(409, 'import_not_saved');
			}
			return {...statement, account};
		});
	}

	private async chooseAccounts(
		ownerId: Account['id'],
		accountRows: readonly AccountRows[],
		accountChoices: AccountChoices,
		headerlessLayouts: ReadonlySet<string>,
	): Promise<PlannedStatement[]> {
		const syncedAccounts = accountRows.some((rows) => rows.iban || rows.bank || bankCodeAndAccount(rows))
			? await this.dataSource.getRepository(BankAccount).find({
					where: {bankConnection: {accountId: ownerId, provider: Not(BANK_CONNECTION_PROVIDERS.FILE)}},
					relations: {bankConnection: true},
					order: {id: 'ASC'},
				})
			: [];
		const statements = nameBanks(accountRows, syncedAccounts);
		const choiceKeys = new Set(statements.map(choiceKeyOf));
		for (const key of accountChoices.keys()) {
			if (!choiceKeys.has(key)) throw new BankImportRefusalError('target_account_mismatch');
		}
		let loadedFileAccounts: Promise<FileAccounts> | undefined;
		const fileAccountsOnce = () =>
			(loadedFileAccounts ??= FileAccounts.load(
				this.dataSource.manager,
				ownerId,
				accountRows.map(({currency}) => currency),
			));

		const planned: PlannedStatement[] = [];
		const questions: OpenQuestion[] = [];
		for (const statement of statements) {
			const {rows, bank} = statement;
			const choice = accountChoices.get(choiceKeyOf(statement) ?? '');
			if (bank && choice !== undefined) {
				planned.push(await this.placeWhereChosen(ownerId, choice, rows, bank));
				continue;
			}
			const fitting = fittingAccounts(statement, syncedAccounts);
			const headerless = readByHeaderlessLayout(rows, headerlessLayouts);
			if (headerless || fitting.length > 1) {
				questions.push({
					rows,
					bank,
					ambiguous: !headerless,
					first: fitting,
					layoutPreview: headerless ? headerlessLayoutPreview(rows, headerlessLayouts) : null,
				});
				continue;
			}
			const synced = fitting.at(0) ?? null;
			const account = synced ?? (rows.iban && rows.learnedBank ? (await fileAccountsOnce()).find(rows) : null);
			const unproven = rowsToConfirm(rows);
			if (!account || !unproven || (await this.isConfirmed(ownerId, account, unproven))) {
				planned.push(synced ? inSyncedAccount(rows, synced, !rows.bank) : inFileAccount(rows, account));
				continue;
			}
			const answered = !rows.bank && bank ? (await fileAccountsOnce()).find(newAccountRows(rows, bank)) : null;
			if (answered && (await this.isConfirmed(ownerId, answered, unproven))) {
				planned.push(inFileAccount(rows, answered));
				continue;
			}
			questions.push({rows, bank, ambiguous: false, first: [account], layoutPreview: null});
		}
		if (questions.length > 0) throw await this.askOwner(ownerId, questions, await fileAccountsOnce());
		return planned;
	}

	private async askOwner(
		ownerId: Account['id'],
		questions: readonly OpenQuestion[],
		fileAccounts: FileAccounts,
	): Promise<BankImportRefusalError> {
		const ownedAccounts = questions.every(({ambiguous}) => ambiguous)
			? []
			: await this.dataSource.getRepository(BankAccount).find({
					where: {bankConnection: {accountId: ownerId}},
					relations: {bankConnection: true},
					order: {id: 'ASC'},
				});
		return new BankImportRefusalError(
			questions.some(({ambiguous}) => ambiguous) ? 'ambiguous_target_account' : 'target_account_unconfirmed',
			null,
			questions.flatMap(({rows, bank, ambiguous, first, layoutPreview}): BankImportAccountQuestion[] => {
				if (!bank) return [];
				const others = ambiguous
					? []
					: ownedAccounts.filter(
							({id, currency, isActive}) =>
								isActive && currency === rows.currency && !first.some((account) => account.id === id),
						);
				const fileAccount = fileAccounts.find(newAccountRows(rows, bank));
				const unlisted = fileAccount && ![...first, ...others].some(({id}) => id === fileAccount.id);
				return [
					{
						bank,
						currency: rows.currency,
						candidates: [
							...byBankThenName(first, bank),
							...byBankThenName(unlisted ? [...others, fileAccount] : others, bank),
						].map(toAccountCandidate),
						newAccount: !fileAccount,
						layoutPreview,
					},
				];
			}),
		);
	}

	private async placeWhereChosen(
		ownerId: Account['id'],
		choice: string,
		rows: AccountRows,
		bank: string,
	): Promise<PlannedStatement> {
		if (choice === ACCOUNT_CHOICE_NEW) return inFileAccount(rows, null, newAccountRows(rows, bank));
		const account = (await findOwnedAccounts(this.dataSource.manager, ownerId, [choice])).get(choice);
		if (!account || account.currency !== rows.currency) {
			throw new BankImportRefusalError('target_account_mismatch');
		}
		return isFileAccount(account) ? inFileAccount(rows, account) : inSyncedAccount(rows, account, true);
	}

	private async placeInNamedAccount(
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		accountRows: readonly AccountRows[],
	): Promise<PlannedStatement> {
		const account = (await findOwnedAccounts(this.dataSource.manager, ownerId, [bankAccountId])).get(bankAccountId);
		const [rows] = accountRows;
		if (!account || accountRows.length !== 1 || rows.currency !== account.currency) {
			throw new BankImportRefusalError('target_account_mismatch');
		}
		if (isFileAccount(account)) {
			const fileAccounts = await FileAccounts.load(this.dataSource.manager, ownerId, [rows.currency]);
			if (!rows.bank && fileAccounts.find(rows)?.id !== account.id) {
				throw new BankImportRefusalError('target_account_mismatch');
			}
			return inFileAccount(rows, account);
		}
		if (rows.iban && contradictsAccount(account, rows.iban, rows.currency)) {
			throw new BankImportRefusalError('target_account_mismatch');
		}
		return inSyncedAccount(rows, account, true);
	}

	private async isConfirmed(ownerId: Account['id'], account: BankAccount, rows: AccountRows): Promise<boolean> {
		const range = (await createOwnerScopedQuery(this.dataSource.getRepository(BankTransaction), ownerId)
			.select(
				`to_char(MIN(COALESCE("transaction"."bookingDate", "transaction"."valueDate")), 'YYYY-MM-DD')`,
				'from',
			)
			.addSelect(
				`to_char(MAX(COALESCE("transaction"."bookingDate", "transaction"."valueDate")), 'YYYY-MM-DD')`,
				'to',
			)
			.andWhere('transaction.bankAccountId = :bankAccountId', {bankAccountId: account.id})
			.getRawOne<{from: string | null; to: string | null}>()) ?? {from: null, to: null};
		if (!range.from || !range.to) return true;
		const {from, to} = range;
		let largest: {rows: NormalizedRow[]; inRange: number[]} | null = null;
		for (const {rows: formatRows} of rows.byFormat) {
			const inRange = formatRows.flatMap((row, index) => {
				const day = matchDay(row);
				return day && day >= from && day <= to ? [index] : [];
			});
			if (inRange.length > (largest?.inRange.length ?? 0)) largest = {rows: formatRows, inRange};
		}
		if (!largest || largest.inRange.length < UNCONFIRMED_ACCOUNT_MIN_OVERLAP_ROWS) return true;
		const incoming = largest.rows.map(toMatchRow);
		const candidates = await findMatchCandidates(this.dataSource.manager, ownerId, account.id, largest.rows);
		const {outcomes} = matchFor(
			bankCodeAndAccount(rows) ? 'confirmedStatement' : 'plainStatement',
			incoming,
			candidates,
		);
		const matched = largest.inRange.filter((index) => outcomes[index].kind === 'matched').length;
		const {numerator, denominator} = UNCONFIRMED_ACCOUNT_MIN_MATCH_SHARE;
		return matched * denominator >= largest.inRange.length * numerator;
	}
}

function inSyncedAccount(rows: AccountRows, account: BankAccount, known: boolean): PlannedStatement {
	return {rows, account, filedUnder: rows, matching: known ? 'confirmedStatement' : 'plainStatement'};
}

function inFileAccount(rows: AccountRows, account: BankAccount | null, filedUnder = rows): PlannedStatement {
	const namedByReader = filedUnder.iban !== null && filedUnder.learnedBank === null;
	return {rows, account, filedUnder, matching: namedByReader ? 'statementBetweenNumberings' : 'plainStatement'};
}

function isFileAccount({bankConnection}: BankAccount): boolean {
	return bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE;
}

async function findOwnedAccounts(
	manager: EntityManager,
	ownerId: Account['id'],
	ids: readonly BankAccount['id'][],
): Promise<Map<BankAccount['id'], BankAccount>> {
	if (ids.length === 0) return new Map();
	const accounts = await manager.getRepository(BankAccount).find({
		where: {id: In([...new Set(ids)]), bankConnection: {accountId: ownerId}},
		relations: {bankConnection: true},
	});
	return new Map(accounts.map((account) => [account.id, account]));
}

async function createAccount(
	manager: EntityManager,
	connection: BankConnection,
	{name, providerAccountId, hashSeed, iban, currency}: NewAccount,
): Promise<BankAccount> {
	const bankAccounts = manager.getRepository(BankAccount);
	return bankAccounts.save(
		bankAccounts.create({
			bankConnection: {id: connection.id},
			providerAccountId,
			identificationHash: fileIdentificationHash(hashSeed),
			iban,
			name,
			currency,
			isActive: true,
		}),
	);
}

function refuseBankConflicts(statements: readonly PreviewedStatement[]): void {
	const local = statements.filter(({rows}) => !rows.iban && !rows.bank);
	for (const {account, bankEvidence} of local) {
		if (!account || !isFileAccount(account)) continue;
		const conflict = bankEvidence.find(({identity}) => differentBanks(account.bankIdentity, identity));
		if (conflict) throw new BankImportRefusalError('account_bank_conflict', conflict.file);
	}
	const evidenceByAccount = new Map<string, BankEvidence[]>();
	for (const {account, newAccount, bankEvidence} of local) {
		const key = account ? account.id : newAccount.key;
		evidenceByAccount.set(key, [...(evidenceByAccount.get(key) ?? []), ...bankEvidence]);
	}
	for (const evidence of evidenceByAccount.values()) {
		const conflict = evidence.find(({identity}, index) =>
			evidence.slice(0, index).some((known) => differentBanks(known.identity, identity)),
		);
		if (conflict) throw new BankImportRefusalError('account_bank_conflict', conflict.file);
	}
}

async function refusePastAccountLimit(manager: EntityManager, ownerId: Account['id'], added: number): Promise<void> {
	if (added === 0) return;
	const held = await manager.getRepository(BankAccount).countBy({
		bankConnection: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
	});
	if (held + added > BANK_IMPORT_MAX_IMPORTED_ACCOUNTS) throw new BankImportRefusalError('account_limit_reached');
}

function contradictsAccount(
	account: Pick<BankAccount, 'iban' | 'identificationHash'>,
	iban: string,
	currency: string,
): boolean {
	const storedIban = normalizeStoredIban(account.iban);
	if (storedIban) return storedIban !== iban;
	return (
		isIbanIdentificationHash(account.identificationHash) &&
		!verifyIbanAgainstIdentificationHash(account.identificationHash, iban, currency)
	);
}

class FileAccounts {
	private readonly byKey = new Map<string, BankAccount>();

	private constructor(accounts: readonly BankAccount[]) {
		for (const account of accounts) this.register(accountKey(account.currency, account.providerAccountId), account);
		for (const account of accounts) {
			const bank = account.iban ? null : accountBank(account);
			if (bank !== null) this.register(bankKey(account.currency, bank), account);
		}
	}

	static async load(
		manager: EntityManager,
		ownerId: Account['id'],
		currencies: readonly string[],
	): Promise<FileAccounts> {
		if (currencies.length === 0) return new FileAccounts([]);
		const accounts = await manager.getRepository(BankAccount).find({
			where: {
				bankConnection: {accountId: ownerId, provider: BANK_CONNECTION_PROVIDERS.FILE},
				currency: In([...new Set(currencies)]),
			},
			relations: {bankConnection: true},
			order: {id: 'ASC'},
		});
		return new FileAccounts(accounts);
	}

	find(rows: AccountRows): BankAccount | null {
		return this.byKey.get(newAccountFor(rows).key) ?? null;
	}

	private register(key: string, account: BankAccount): void {
		if (!this.byKey.has(key)) this.byKey.set(key, account);
	}
}

function newAccountFor({identifier, iban, bank, currency}: AccountRows): NewAccount {
	if (bank) {
		return {
			key: bankKey(currency, bank),
			name: `${bank} ${currency}`,
			providerAccountId: fileBankAccountId(bank, currency),
			hashSeed: `bank:${bank}:${currency}`,
			iban,
			currency,
		};
	}
	const providerAccountId = fileAccountProviderId(identifier, currency);
	return {
		key: accountKey(currency, providerAccountId),
		name: iban ? iban.replace(/(.{4})(?=.)/g, '$1 ') : identifier,
		providerAccountId,
		hashSeed: `${identifier}:${currency}`,
		iban,
		currency,
	};
}

function accountKey(currency: string, providerAccountId: string): string {
	return `account:${currency}:${providerAccountId}`;
}

function bankKey(currency: string, bank: string): string {
	return `bank:${currency}:${bankNameKey(bank)}`;
}

function fileBankAccountOf(account: BankAccount, bank: string): boolean {
	const ofBank = fileAccountBank(account);
	return ofBank !== null && bankNameKey(ofBank) === bankNameKey(bank);
}

function nameBanks(accountRows: readonly AccountRows[], syncedAccounts: readonly BankAccount[]): NamedStatement[] {
	const statements = accountRows.map((rows): NamedStatement => {
		const parts = bankCodeAndAccount(rows);
		const bankCodeHolders = parts
			? syncedAccounts.filter(({iban, currency}) => currency === rows.currency && ibanHolds(iban, parts))
			: [];
		const learnedBank = rows.byFormat.every(({learned}) => learned) ? rows.learnedBank : null;
		return {rows, bankCodeHolders, bank: rows.bank ?? learnedBank ?? holdersBank(bankCodeHolders)};
	});
	return statements.map((statement) => {
		const shared = statements.some((other) => other !== statement && choiceKeyOf(other) === choiceKeyOf(statement));
		return !statement.rows.bank && shared ? {...statement, bank: null} : statement;
	});
}

function choiceKeyOf({rows, bank}: NamedStatement): string | null {
	return bank ? `${bank}:${rows.currency}` : null;
}

function fittingAccounts(
	{rows: {iban, bank, currency}, bankCodeHolders}: NamedStatement,
	syncedAccounts: readonly BankAccount[],
): BankAccount[] {
	if (iban) {
		return syncedAccounts.filter(
			(account) =>
				account.currency === currency &&
				(normalizeStoredIban(account.iban) === iban ||
					verifyIbanAgainstIdentificationHash(account.identificationHash, iban, currency)),
		);
	}
	const fitting = bank
		? syncedAccounts.filter(
				(account) =>
					account.currency === currency &&
					bankNameKey(account.bankConnection.aspspName) === bankNameKey(bank),
			)
		: bankCodeHolders;
	const active = fitting.filter(({isActive}) => isActive);
	return active.length > 0 ? active : fitting;
}

function holdersBank(holders: readonly BankAccount[]): string | null {
	const names = new Map(holders.map(({bankConnection: {aspspName}}) => [bankNameKey(aspspName), aspspName.trim()]));
	return names.size === 1 ? [...names.values()][0] : null;
}

/**
 * OFX: an account id without an IBAN gives `BANKID`, `BRANCHID` and `ACCTID`; MT940 a bank code and account number such
 * as `BLZ/Kontonummer`.
 */
function bankCodeAndAccount(rows: AccountRows): string[] | null {
	if (rows.iban || rows.bank) return null;
	const parts = rows.identifier
		.toUpperCase()
		.split(/[^A-Z0-9]+/)
		.filter(Boolean);
	return parts.length >= 2 ? parts : null;
}

/**
 * IBAN: the national part starts with the bank code (after the letters some countries put first) and holds the other
 * parts after it in order, each with or without leading zeros (DE `BLZ` and `Kontonummer`, FR bank, branch and account,
 * UK bank and sort code).
 */
function ibanHolds(iban: string | null, parts: readonly string[]): boolean {
	const normalized = normalizeStoredIban(iban);
	if (!normalized) return false;
	const pattern = parts.map((part) => `0*${part.replace(/^0+(?=.)/, '')}`).join('[A-Z0-9]*?');
	return new RegExp(`^[A-Z]*${pattern}`).test(normalized.slice(4));
}

function headerlessPart({layout}: {layout: string | null}, headerlessLayouts: ReadonlySet<string>): boolean {
	return layout !== null && headerlessLayouts.has(layout);
}

function readByHeaderlessLayout(rows: AccountRows, headerlessLayouts: ReadonlySet<string>): boolean {
	return rows.byFormat.some((part) => headerlessPart(part, headerlessLayouts));
}

function headerlessLayoutPreview(rows: AccountRows, headerlessLayouts: ReadonlySet<string>): BankImportLayoutPreview {
	const files = rows.byFormat.flatMap((part) => (headerlessPart(part, headerlessLayouts) ? part.byStatement : []));
	return {
		...previewOfRows(files.flat(), []),
		firstRows: files
			.flatMap((fileRows) => fileRows.slice(0, PREVIEW_ROWS_PER_FILE))
			.slice(0, MAX_PREVIEW_ROWS)
			.map(previewRow),
		lastRows: [],
	};
}

function evidenceOn(
	account: BankAccount,
	rows: AccountRows,
	headerlessLayouts: ReadonlySet<string>,
): readonly BankEvidence[] {
	const guessed =
		rows.bank !== null &&
		rows.byFormat.every((part) => headerlessPart(part, headerlessLayouts)) &&
		!fileBankAccountOf(account, rows.bank);
	return guessed ? [] : rows.bankEvidence;
}

function rowsToConfirm(rows: AccountRows): AccountRows | null {
	if (!rows.iban) return rows;
	return rows.learnedBank ? {...rows, byFormat: rows.byFormat.filter(({learned}) => learned)} : null;
}

function withoutAccount(rows: AccountRows, bank: string): AccountRows {
	return {...rows, identifier: bank, iban: null, bank, learnedBank: null};
}

function newAccountRows(rows: AccountRows, bank: string): AccountRows {
	return rows.iban ? withoutAccount(rows, bank) : rows;
}

function byBankThenName(accounts: readonly BankAccount[], bank: string): BankAccount[] {
	const bankRank = (account: BankAccount) => {
		const ofAccount = accountBank(account);
		return Number(ofAccount === null || bankNameKey(ofAccount) !== bankNameKey(bank));
	};
	const shownName = ({alias, details, name}: BankAccount) => alias || details || name || '';
	return [...accounts].sort(
		(left, right) =>
			bankRank(left) - bankRank(right) ||
			Number(!shownName(left)) - Number(!shownName(right)) ||
			shownName(left).localeCompare(shownName(right), undefined, {sensitivity: 'base'}) ||
			(left.cashAccountType ?? '').localeCompare(right.cashAccountType ?? '') ||
			left.id.localeCompare(right.id),
	);
}

function toAccountCandidate(account: BankAccount): BankImportAccountCandidate {
	return {
		bankAccountId: account.id,
		name: account.name,
		details: account.details,
		alias: account.alias,
		cashAccountType: account.cashAccountType,
		maskedIdentifier: account.maskedIdentifier,
		currency: account.currency,
		bankName: accountBank(account) ?? UNKNOWN_BANK,
		imported: account.bankConnection.provider === BANK_CONNECTION_PROVIDERS.FILE,
	};
}

function normalizeStoredIban(iban: string | null): string | null {
	return iban ? iban.replace(/\s+/g, '').toUpperCase() : null;
}
