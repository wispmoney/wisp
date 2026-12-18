import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {AccountRecordsCopy} from '../services/imported-row-records';

/**
 * The rows a join changed besides transactions, as they were before it: the imported account, the imports and their
 * kept rows of either account, the pairs kept apart that went with the imported account, the hidden recurring series
 * whose payments it replaced, and the correction rows of the transactions it deleted.
 */
export type JoinedRowsBefore = {
	account: Record<string, unknown>;
	importRecords: AccountRecordsCopy;
	keptApart: unknown[];
	seriesHides: unknown[];
	correctionRows: unknown[];
};

/**
 * One join an owner may take back. Its copy (`before`, `BankAccountJoinUndoRow`) is kept for an hour; the record itself
 * a day longer, so an old reference is told apart from another owner's.
 */
@Entity('bank_account_join_undos')
@Index('idx_bank_account_join_undos_account', ['accountId'])
@Index('idx_bank_account_join_undos_created', ['createdAt'])
export class BankAccountJoinUndo {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_account_join_undos'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_account_join_undos_account'})
	account?: Account;

	@Column({type: 'uuid'})
	importedBankAccountId: string;

	@Column({type: 'uuid'})
	syncedBankAccountId: string;

	/** The joined account's transactions as the join left them (`joinedAccountFingerprint`); null once it can't be undone. */
	@Column({type: 'varchar', length: 32, nullable: true})
	fingerprint: string | null;

	@Column({type: 'jsonb', nullable: true})
	before: JoinedRowsBefore | null;

	@Column({type: 'timestamptz', nullable: true})
	undoneAt: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
