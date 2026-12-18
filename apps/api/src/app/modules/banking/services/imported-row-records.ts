import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import type {BankConnection} from '../bank-connection.entity';
import type {BankTransaction} from '../bank-transaction.entity';
import type {OwnerEdits} from './bank-transaction-persistence.service';

export type ImportedRowQuestion = {imported: BankTransaction; candidateIds: string[]};

export type RemovedImportedRow = {row: BankTransaction; ownerEdits: OwnerEdits | null};

/** An owner's import records naming or holding some accounts, and those accounts' kept rows, copied as they were. */
export type AccountRecordsCopy = {
	bankAccountIds: string[];
	importIds: string[];
	imports: unknown[];
	rows: unknown[];
};

/** A closing balance a statement stated for an account: the signed decimal as of the end of `date`. */
export type StatementClosingBalance = {date: string; amount: string};

/**
 * What an owner's imports say about one account they wrote to: the newest booking day an import gave it, and
 * the stretches between two of its statements whose balances do not follow on (`YYYY-MM-DD`, the earlier statement's
 * closing day and the later one's opening day).
 */
export type AccountImportCoverage = {
	bankAccountId: BankAccount['id'];
	through: string | null;
	gaps: Array<{from: string; to: string}>;
};

/**
 * What file import records about the rows it added (its import records, doubtful and never-sent rows), kept true by
 * banking's writes. File import implements it and registers it (`ImportedRowRecordsRegistry`); every call runs in the
 * caller's transaction, through `manager`.
 */
export interface ImportedRowRecords {
	/** Of these imported rows, the ones an owner's answer keeps: a resolution `new` points at them. */
	findKeptByOwner(
		manager: EntityManager,
		ownerId: Account['id'],
		transactionIds: readonly string[],
	): Promise<Set<string>>;
	/** Sync took these imported rows of the account over: their open questions go. */
	recordTakenOver(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		transactionIds: readonly string[],
	): Promise<void>;
	/** Returns how many rows were newly asked about. */
	askAbout(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		questions: readonly ImportedRowQuestion[],
	): Promise<number>;
	/**
	 * Locks the owner's import records of these ids, in id order, and returns the ids still there. Taken before the
	 * rows they recorded, as the lock order puts it.
	 */
	lockImports(manager: EntityManager, ownerId: Account['id'], importIds: readonly string[]): Promise<Set<string>>;
	/**
	 * Sync is about to delete these imported rows of the account: each is kept on its import as removed by sync, with
	 * its edits, its open questions go and answered ones stop pointing at it.
	 */
	recordRemovedBySync(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		removed: readonly RemovedImportedRow[],
	): Promise<void>;
	/**
	 * The newest closing balance an import recorded for the account, the newest import's on a tie; only the
	 * imports of the account's owner count.
	 */
	findNewestClosingBalance(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<StatementClosingBalance | null>;
	findImportCoverage(manager: EntityManager, ownerId: Account['id']): Promise<AccountImportCoverage[]>;
	findAccountsWithClosingBalances(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
	): Promise<BankAccount['id'][]>;
	/**
	 * Refuses (404) an import that is not the owner's. A plain read: the caller locked the import record already, after
	 * the write's locks, as the lock order puts it.
	 */
	refuseUnownedImport(manager: EntityManager, ownerId: Account['id'], importId: string): Promise<void>;
	/**
	 * The owner's account is about to be deleted with its rows: the imports that wrote to no other account still there
	 * go, and the others stop naming it, their counts losing its open rows.
	 */
	forgetAccount(manager: EntityManager, ownerId: Account['id'], bankAccountId: BankAccount['id']): Promise<void>;
	moveToConnection(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankConnection['id'],
		to: BankConnection['id'],
	): Promise<void>;
	/**
	 * The owner's imports of these ids, in id order, as `lockImports` locks them: the ones naming the account, or
	 * holding its rows.
	 */
	findImportsOfAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<string[]>;
	/**
	 * An imported-files account's rows were joined into a synced account (`to`): its imports and their questions name
	 * that account instead, an import filed under the imported-files connection is filed under `to`'s connection unless
	 * it still names or holds another imported-files account, and its closing balances go, as a synced account's
	 * balance comes from its bank. Its import records are locked.
	 */
	moveAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankAccount['id'],
		to: {bankAccountId: BankAccount['id']; connectionId: BankConnection['id']},
	): Promise<void>;
	/** The import records naming or holding these accounts, and the accounts' kept rows, as they are now. */
	copyAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountIds: readonly BankAccount['id'][],
	): Promise<AccountRecordsCopy>;
	/**
	 * Puts a copy back: each import record as it was, filed under `fileConnection.to` where it was filed under
	 * `fileConnection.from`, and the accounts' kept rows as they were, but a question about a row that is gone. The caller
	 * locked the import records (`lockImports`) and put the accounts and their rows back first.
	 */
	restoreAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		copy: AccountRecordsCopy,
		fileConnection: {from: BankConnection['id']; to: BankConnection['id']},
	): Promise<void>;
	/** Tag `from` was merged into `into`: rows sync removed get `into` back in its place when the owner adds them. */
	replaceSavedTag(manager: EntityManager, ownerId: Account['id'], from: string, into: string): Promise<void>;
}

/** Holds the registered `ImportedRowRecords`, so banking keeps file import's records true without depending on it. */
@Injectable()
export class ImportedRowRecordsRegistry {
	private registered: ImportedRowRecords | null = null;

	register(records: ImportedRowRecords): void {
		this.registered = records;
	}

	get records(): ImportedRowRecords {
		if (!this.registered) throw new Error('No imported row records are registered.');
		return this.registered;
	}
}
