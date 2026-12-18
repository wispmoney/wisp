import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {Correction} from './correction-records';

/**
 * One correction an owner may take back. Only the newest keeps its rows (`CorrectionUndoRow`), for an hour; the record
 * itself stays a day longer, so an old reference is told apart from another owner's.
 */
@Entity('correction_undos')
@Index('idx_correction_undos_account', ['accountId'])
@Index('idx_correction_undos_created', ['createdAt'])
export class CorrectionUndo {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_correction_undos'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_correction_undos_account'})
	account?: Account;

	/** Null once it can't be undone any more. */
	@Column({type: 'jsonb', nullable: true})
	correction: Correction | null;

	/** How many rows the correction changed; a row deleted since is gone from `CorrectionUndoRow` but still counts. */
	@Column({type: 'integer', default: 0})
	changed: number;

	/** How many rows undoing it restored; null until undone. */
	@Column({type: 'integer', nullable: true})
	restored: number | null;

	/** When a newer correction took its place. */
	@Column({type: 'timestamptz', nullable: true})
	replacedAt: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
