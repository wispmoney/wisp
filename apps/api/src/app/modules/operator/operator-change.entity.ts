import type {OperatorControl} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

/** One change an operator made with a stats-page control: who, which control, the new value and when. */
@Entity('operator_changes')
@Index('idx_operator_changes_created', ['createdAt'])
export class OperatorChange {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_operator_changes'})
	id: string;

	@Column({type: 'uuid', nullable: true})
	operatorId: string | null;

	@ManyToOne(() => Account, {onDelete: 'SET NULL', nullable: true})
	@JoinColumn({name: 'operatorId', foreignKeyConstraintName: 'fk_operator_changes_operator'})
	operator?: Account | null;

	@Column({type: 'varchar', length: 32})
	control: OperatorControl;

	/** The new banner text, the new daily limit, or `set` or `cleared` for the not-counted flag. */
	@Column({type: 'text'})
	value: string;

	/** The account a not-counted change marked; never shown on the stats page. */
	@Column({type: 'uuid', nullable: true})
	accountId: string | null;

	@ManyToOne(() => Account, {onDelete: 'SET NULL', nullable: true})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_operator_changes_account'})
	account?: Account | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
