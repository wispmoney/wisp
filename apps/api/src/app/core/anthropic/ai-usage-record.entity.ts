import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

/**
 * What a model call was for: categorizing rows, categorizing them again with a merchant lookup's results, naming the
 * business behind merchants, or working out an unknown file's columns.
 */
export const AI_CALL_KINDS = [
	'CATEGORIZE',
	'CATEGORIZE_AFTER_LOOKUP',
	'MERCHANT_IDENTIFICATION',
	'COLUMN_MAPPER',
] as const;
export type AiCallKind = (typeof AI_CALL_KINDS)[number];

/**
 * One model call the API was billed for: its kind, account, model, token counts, searches and cost. It holds counts
 * only, never request or reply content. A deleted account's records stay, without the account, because the money
 * was spent.
 */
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

	/** Web searches whose results the call read. */
	@Column({type: 'integer'})
	searches: number;

	/** USD at list price; null for a model without a list price (`claude-prices.ts`). */
	@Column({type: 'numeric', precision: 14, scale: 9, nullable: true})
	costUsd: string | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
