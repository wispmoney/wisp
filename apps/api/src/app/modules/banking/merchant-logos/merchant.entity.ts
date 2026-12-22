import {
	Column,
	CreateDateColumn,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	PrimaryGeneratedColumn,
	UpdateDateColumn,
} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {MerchantKind, MerchantSiteVerdict} from '../categorization/bank-transaction-categorization.types';
import {MerchantLogo} from './merchant-logo.entity';

export const MERCHANT_STATUSES = {PENDING: 'PENDING', IDENTIFIED: 'IDENTIFIED', NONE: 'NONE'} as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[keyof typeof MERCHANT_STATUSES];

@Entity('merchants')
@Index('idx_merchants_account_key', ['accountId', 'key'], {unique: true})
export class Merchant {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId'})
	account: Account;

	@Column({type: 'text'})
	key: string;

	@Column({type: 'varchar', length: 16, default: 'PENDING'})
	status: MerchantStatus;

	@Column({type: 'varchar', length: 16, nullable: true})
	kind: MerchantKind | null;

	@Column({type: 'varchar', length: 120, nullable: true})
	brand: string | null;

	@Column({type: 'varchar', length: 120, nullable: true})
	company: string | null;

	@Column({type: 'varchar', length: 253, nullable: true})
	domain: string | null;

	@Column({type: 'boolean', default: false})
	domainConfident: boolean;

	@Column({type: 'uuid', nullable: true})
	logoId: string | null;

	@ManyToOne(() => MerchantLogo, {onDelete: 'SET NULL', nullable: true})
	@JoinColumn({name: 'logoId'})
	logo: MerchantLogo | null;

	@Column({type: 'varchar', length: 16, nullable: true})
	siteVerdict: MerchantSiteVerdict | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	checkedSiteTextVersion: string | null;

	@Column({type: 'int', default: 0})
	attempts: number;

	@Column({type: 'timestamptz', nullable: true})
	retryAfter: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
