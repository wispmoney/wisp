import {Column, Entity, JoinColumn, ManyToOne, PrimaryColumn} from 'typeorm';

import {BankAccountJoinUndo} from './bank-account-join-undo.entity';

/** A transaction as it was before a join that moved, deleted or changed it, with its tags. */
@Entity('bank_account_join_undo_rows')
export class BankAccountJoinUndoRow {
	@PrimaryColumn({type: 'uuid', primaryKeyConstraintName: 'pk_bank_account_join_undo_rows'})
	undoId: string;

	@PrimaryColumn({type: 'uuid', primaryKeyConstraintName: 'pk_bank_account_join_undo_rows'})
	transactionId: string;

	@ManyToOne(() => BankAccountJoinUndo, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'undoId', foreignKeyConstraintName: 'fk_bank_account_join_undo_rows_undo'})
	undo?: BankAccountJoinUndo;

	@Column({type: 'jsonb'})
	before: Record<string, unknown>;

	@Column({type: 'uuid', array: true})
	tagIds: string[];
}
