import type {DataExportStatus} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

/** An "Export all data" file the owner asked for, kept until `expiresAt` and only for them. */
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

	/** The zip; null until the job built it. */
	@Column({type: 'bytea', nullable: true, select: false})
	content: Buffer | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	/** When the file is deleted; set when it is ready. */
	@Column({type: 'timestamptz', nullable: true})
	expiresAt: Date | null;
}
