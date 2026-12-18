import {Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn} from 'typeorm';

import {BankTransaction} from '../bank-transaction.entity';
import type {CorrectedRowRole, RowBeforeCategory} from './correction-records';
import {CorrectionUndo} from './correction-undo.entity';

@Entity('correction_undo_rows')
@Index('idx_correction_undo_rows_transaction', ['transactionId'])
export class CorrectionUndoRow {
	@PrimaryColumn({type: 'uuid', primaryKeyConstraintName: 'pk_correction_undo_rows'})
	undoId: string;

	@PrimaryColumn({type: 'uuid', primaryKeyConstraintName: 'pk_correction_undo_rows'})
	transactionId: string;

	@ManyToOne(() => CorrectionUndo, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'undoId', foreignKeyConstraintName: 'fk_correction_undo_rows_undo'})
	undo?: CorrectionUndo;

	@ManyToOne(() => BankTransaction, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'transactionId', foreignKeyConstraintName: 'fk_correction_undo_rows_transaction'})
	transaction?: BankTransaction;

	@Column({type: 'varchar', length: 16, nullable: true})
	role: CorrectedRowRole | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	category: string | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	inputHash: string | null;

	@Column({type: 'jsonb', nullable: true})
	before: RowBeforeCategory | null;
}
