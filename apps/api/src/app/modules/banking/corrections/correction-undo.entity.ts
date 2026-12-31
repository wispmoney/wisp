import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {Correction} from './correction-records';

@Entity('correction_undos')
@Index('idx_correction_undos_account', ['accountId'])
@Index('idx_correction_undos_created', ['createdAt'])
@Index('uq_correction_undos_account_save', ['accountId', 'saveId'], {unique: true})
export class CorrectionUndo {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_correction_undos'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_correction_undos_account'})
	account?: Account;

	@Column({type: 'jsonb', nullable: true})
	correction: Correction | null;

	@Column({type: 'integer', default: 0})
	changed: number;

	@Column({type: 'integer', default: 0})
	leftAsIs: number;

	@Column({type: 'integer', nullable: true})
	restored: number | null;

	@Column({type: 'timestamptz', nullable: true})
	replacedAt: Date | null;

	@Column({type: 'uuid', nullable: true})
	saveId: string | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	saveHash: string | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
