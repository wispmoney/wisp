import {Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

@Entity('recurring_snapshots')
export class RecurringSnapshot {
	@PrimaryColumn({type: 'uuid'})
	accountId: string;

	@OneToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId'})
	account: Account;

	@Column({type: 'varchar', length: 32})
	inputVersion: string;

	@Column({type: 'varchar', length: 32})
	rulesVersion: string;

	@Column({type: 'jsonb'})
	payload: unknown;

	@UpdateDateColumn({type: 'timestamptz'})
	computedAt: Date;
}
