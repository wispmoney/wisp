import type {BankImportFormat, BankImportStatementGap, DateRange} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import type {PendingPaymentInFile} from '@modules/banking/transactions/imported-row-records';

// apps/api/docs/file-import.md, "Balances": older imports hold only the date and the amount, and one stored for a linked account never sets the current balance.
export type BankImportClosingBalance = {
	bankAccountId: string;
	date: string;
	amount: string;
	from?: string;
	firstPayment?: string | null;
	opening?: string | null;
	onlyPastDays?: true;
};

// apps/api/docs/file-import.md, "Final days and writing": older imports don't hold the days of each file.
export type BankImportAccountLastDay = {
	bankAccountId: string;
	date: string;
	files?: DateRange[];
	pending?: Array<PendingPaymentInFile & {balanceAfter?: string | null}>;
};

@Entity('bank_imports')
@Index('idx_bank_imports_account_created', ['accountId', 'createdAt'])
@Index('idx_bank_imports_connection', ['bankConnectionId'])
export class BankImport {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_imports'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_imports_account'})
	account?: Account;

	@Column({type: 'uuid'})
	bankConnectionId: string;

	@ManyToOne(() => BankConnection, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'bankConnectionId', foreignKeyConstraintName: 'fk_bank_imports_connection'})
	bankConnection?: BankConnection;

	@Column({type: 'varchar', length: 64})
	fileHash: string;

	@Column({type: 'varchar', length: 16})
	format: BankImportFormat;

	@Column({type: 'varchar', length: 64, nullable: true})
	bankId: string | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	layout: string | null;

	@Column({type: 'integer'})
	filesCount: number;

	@Column({type: 'integer'})
	rowsParsed: number;

	@Column({type: 'integer'})
	rowsAdded: number;

	@Column({type: 'integer'})
	rowsAlreadyPresent: number;

	@Column({type: 'integer', default: 0})
	rowsMatchedByReference: number;

	@Column({type: 'integer', default: 0})
	rowsMatchedByBalance: number;

	@Column({type: 'integer', default: 0})
	rowsMatchedByDate: number;

	@Column({type: 'date', nullable: true})
	dateFrom: string | null;

	@Column({type: 'date', nullable: true})
	dateTo: string | null;

	@Column({type: 'uuid', array: true})
	bankAccountIds: string[];

	@Column({type: 'uuid', array: true})
	createdBankAccountIds: string[];

	@Column({type: 'jsonb', default: () => `'[]'::jsonb`})
	closingBalances: BankImportClosingBalance[];

	@Column({type: 'jsonb', default: () => `'[]'::jsonb`})
	statementGaps: BankImportStatementGap[];

	@Column({type: 'jsonb', default: () => `'[]'::jsonb`})
	accountLastDays: BankImportAccountLastDay[];

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
