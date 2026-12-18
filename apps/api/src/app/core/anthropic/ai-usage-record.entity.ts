import type {AiCallKind} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

@Entity('ai_usage_records')
@Index('idx_ai_usage_records_created', ['createdAt'])
@Index('idx_ai_usage_records_account_created', ['accountId', 'createdAt'])
export class AiUsageRecord {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_ai_usage_records'})
	id: string;

	@Column({type: 'uuid', nullable: true})
	accountId: string | null;

	@ManyToOne(() => Account, {onDelete: 'SET NULL', nullable: true})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_ai_usage_records_account'})
	account?: Account;

	@Column({type: 'varchar', length: 32})
	kind: AiCallKind;

	@Column({type: 'varchar', length: 128})
	model: string;

	@Column({type: 'integer'})
	inputTokens: number;

	@Column({type: 'integer'})
	cacheReadTokens: number;

	@Column({type: 'integer'})
	cacheWriteTokens: number;

	@Column({type: 'integer'})
	outputTokens: number;

	@Column({type: 'integer'})
	searches: number;

	@Column({type: 'numeric', precision: 14, scale: 9, nullable: true})
	costUsd: string | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
