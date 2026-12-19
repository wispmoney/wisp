import type {BankImportDoubtfulDecision} from '@wisp/contracts';
import {
	Column,
	CreateDateColumn,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	PrimaryGeneratedColumn,
	UpdateDateColumn,
} from 'typeorm';

import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import type {OwnTransferOverride} from '@modules/banking/own-transfer/own-transfer-detection';

import {BankImport} from './bank-import.entity';
import {NormalizedRow} from './parsers/parse-result';

export const BANK_IMPORT_ROW_KINDS = ['doubtful', 'not_in_bank', 'removed_by_sync'] as const;
export type BankImportRowKind = (typeof BANK_IMPORT_ROW_KINDS)[number];

export const BANK_IMPORT_NEVER_SENT_ROW_KINDS = [
	'not_in_bank',
	'removed_by_sync',
] as const satisfies readonly BankImportRowKind[];

export type BankImportRowOwnerEdits = {
	category: string | null;
	ownTransferOverride: OwnTransferOverride | null;
	leftOutOfTotals?: boolean;
	note?: string | null;
	tagIds?: string[];
};

@Entity('bank_import_doubtful_rows')
@Index('idx_bank_import_doubtful_rows_import', ['importId'])
@Index('idx_bank_import_doubtful_rows_imported_transaction', ['importedTransactionId'])
export class BankImportDoubtfulRow {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_import_doubtful_rows'})
	id: string;

	@Column({type: 'uuid'})
	importId: string;

	@ManyToOne(() => BankImport, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'importId', foreignKeyConstraintName: 'fk_bank_import_doubtful_rows_import'})
	bankImport?: BankImport;

	@Column({type: 'uuid'})
	bankAccountId: string;

	@ManyToOne(() => BankAccount, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'bankAccountId', foreignKeyConstraintName: 'fk_bank_import_doubtful_rows_bank_account'})
	bankAccount?: BankAccount;

	@Column({type: 'varchar', length: 16, default: 'doubtful'})
	kind: BankImportRowKind;

	@Column({type: 'jsonb'})
	row: NormalizedRow;

	@Column({type: 'uuid', array: true})
	candidateTransactionIds: string[];

	@Column({type: 'jsonb', nullable: true})
	ownerEdits: BankImportRowOwnerEdits | null;

	@Column({type: 'uuid', nullable: true})
	importedTransactionId: string | null;

	@ManyToOne(() => BankTransaction, {onDelete: 'CASCADE', nullable: true})
	@JoinColumn({
		name: 'importedTransactionId',
		foreignKeyConstraintName: 'fk_bank_import_doubtful_rows_imported_transaction',
	})
	importedTransaction?: BankTransaction | null;

	@Column({type: 'varchar', length: 16, nullable: true})
	resolution: BankImportDoubtfulDecision | null;

	@Column({type: 'uuid', nullable: true})
	resolvedTransactionId: string | null;

	@ManyToOne(() => BankTransaction, {onDelete: 'SET NULL', nullable: true})
	@JoinColumn({
		name: 'resolvedTransactionId',
		foreignKeyConstraintName: 'fk_bank_import_doubtful_rows_resolved_transaction',
	})
	resolvedTransaction?: BankTransaction | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
