import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import type {BankConnection} from '../bank-connection.entity';
import type {BankTransaction} from '../bank-transaction.entity';
import type {OwnerEdits} from './bank-transaction-persistence.service';

export type ImportedRowQuestion = {imported: BankTransaction; candidateIds: string[]};

export type RemovedImportedRow = {row: BankTransaction; ownerEdits: OwnerEdits | null};

// apps/api/docs/banking-invariants.md, "Imported-row records": a statement closing balance is the signed amount at the end of its day.
export type StatementClosingBalance = {date: string; amount: string};

// apps/api/docs/banking-invariants.md, "Imported-row records": gaps run from the earlier statement's closing day to the later one's opening day.
export type AccountImportCoverage = {
	bankAccountId: BankAccount['id'];
	through: string | null;
	gaps: Array<{from: string; to: string}>;
};

// apps/api/docs/banking-invariants.md, "Imported-row records": file import implements and registers it; every call runs in the caller's transaction.
export interface ImportedRowRecords {
	findKeptByOwner(
		manager: EntityManager,
		ownerId: Account['id'],
		transactionIds: readonly string[],
	): Promise<Set<string>>;
	recordTakenOver(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		transactionIds: readonly string[],
	): Promise<void>;
	askAbout(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		questions: readonly ImportedRowQuestion[],
	): Promise<number>;
	// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": import records are locked before their rows, in id order.
	lockImports(manager: EntityManager, ownerId: Account['id'], importIds: readonly string[]): Promise<Set<string>>;
	recordRemovedBySync(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		removed: readonly RemovedImportedRow[],
	): Promise<void>;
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
	// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": an import record is locked after the write's other locks.
	refuseUnownedImport(manager: EntityManager, ownerId: Account['id'], importId: string): Promise<void>;
	forgetAccount(manager: EntityManager, ownerId: Account['id'], bankAccountId: BankAccount['id']): Promise<void>;
	moveToConnection(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankConnection['id'],
		to: BankConnection['id'],
	): Promise<void>;
	findImportsOfAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<string[]>;
	// apps/api/docs/banking-invariants.md, "Connection removal and sync coordination": an import record that still holds another imported account's rows stays under the imported-files connection.
	moveAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankAccount['id'],
		to: {bankAccountId: BankAccount['id']; connectionId: BankConnection['id']},
	): Promise<void>;
	replaceSavedTag(manager: EntityManager, ownerId: Account['id'], from: string, into: string): Promise<void>;
}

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
