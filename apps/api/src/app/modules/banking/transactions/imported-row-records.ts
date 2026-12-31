import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import type {BankConnection} from '../bank-connection.entity';
import type {BankTransaction} from '../bank-transaction.entity';
import type {OwnerEdits} from './bank-transaction-persistence.service';

export type ImportedRowQuestion = {imported: BankTransaction; candidateIds: string[]};

export type RemovedImportedRow = {row: BankTransaction; ownerEdits: OwnerEdits | null};

export type AccountRecordsCopy = {
	bankAccountIds: string[];
	importIds: string[];
	imports: unknown[];
	rows: unknown[];
};

// apps/api/docs/totals-and-reports.md, "Balances over time": a payment the bank left pending is booked on the day a file lists it.
export type PendingPaymentInFile = {transactionId: BankTransaction['id']; bookedOn: string};

export type ListedPendingPayment = {
	amount: string;
	bookedOn: string;
	balanceAfter: string | null;
	importedAt: string;
};

export type StatementClosingBalance = {date: string; amount: string; importedAt: string; isComplete: boolean};

export type AccountImportCoverage = {
	bankAccountId: BankAccount['id'];
	through: string | null;
	gaps: Array<{from: string; to: string}>;
	files: Array<{from: string; to: string}>;
	olderFrom: string | null;
};

export type BalanceUse = 'restarts' | 'confirms';

// apps/api/docs/totals-and-reports.md, "Balances over time": the pending payments a balance holds are all of them, none, or those a statement's proof takes.
export type HeldPending = 'all' | readonly string[];

export type CoveredPeriod = {
	from: string;
	through: string;
	firstPayment: string | null;
	opening: string | null;
	importedAt?: string;
	stated: {day: string; amount: string; use?: BalanceUse; holds: HeldPending | 'as proven'} | null;
};

export type StatementCoverage = CoveredPeriod & {bankAccountId: BankAccount['id']};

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
	findBalanceImportTime(
		manager: EntityManager,
		ownerId: Account['id'],
		stated: {bankAccountId: BankAccount['id']; day: string},
	): Promise<string | undefined>;
	findAmountImportedAfter(
		manager: EntityManager,
		ownerId: Account['id'],
		added: {bankAccountId: BankAccount['id']; day: string; after: string},
	): Promise<string>;
	hasPaymentsImportedBetween(
		manager: EntityManager,
		ownerId: Account['id'],
		added: {bankAccountId: BankAccount['id']; day: string; after: string; through: string},
	): Promise<boolean>;
	findImportCoverage(manager: EntityManager, ownerId: Account['id']): Promise<AccountImportCoverage[]>;
	findStatementCoverage(manager: EntityManager, ownerId: Account['id']): Promise<StatementCoverage[]>;
	findPendingInFiles(manager: EntityManager, ownerId: Account['id']): Promise<PendingPaymentInFile[]>;
	findListedPending(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<ListedPendingPayment[]>;
	findAccountsWithClosingBalances(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId: BankConnection['id'],
	): Promise<BankAccount['id'][]>;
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
	moveAccount(
		manager: EntityManager,
		ownerId: Account['id'],
		from: BankAccount['id'],
		to: {bankAccountId: BankAccount['id']; connectionId: BankConnection['id']},
	): Promise<void>;
	copyAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountIds: readonly BankAccount['id'][],
	): Promise<AccountRecordsCopy>;
	fingerprintAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		copy: AccountRecordsCopy,
	): Promise<string>;
	restoreAccountRecords(
		manager: EntityManager,
		ownerId: Account['id'],
		copy: AccountRecordsCopy,
		fileConnection: {from: BankConnection['id']; to: BankConnection['id']},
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
