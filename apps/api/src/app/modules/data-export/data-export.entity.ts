import type {DataExportStatus} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

@Entity('data_exports')
@Index('idx_data_exports_account', ['accountId'])
export class DataExport {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId'})
	account: Account;

	@Column({type: 'varchar', length: 16, default: 'building'})
	status: DataExportStatus;

	@Column({type: 'bytea', nullable: true, select: false})
	content: Buffer | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	@Column({type: 'timestamptz', nullable: true})
	expiresAt: Date | null;
}
