import type {StoredBankRequestFileType} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

@Entity('bank_requests')
@Index('idx_bank_requests_account_created', ['accountId', 'createdAt'])
export class BankRequest {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_requests'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_requests_account'})
	account?: Account;

	@Column({type: 'varchar', length: 60})
	bankName: string;

	@Column({type: 'varchar', length: 2})
	country: string;

	@Column({type: 'jsonb'})
	fileTypes: StoredBankRequestFileType[];

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
