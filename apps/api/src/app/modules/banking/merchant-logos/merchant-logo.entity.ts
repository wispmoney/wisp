import {Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn} from 'typeorm';

export const MERCHANT_LOGO_STATUSES = {PENDING: 'PENDING', READY: 'READY', MISSING: 'MISSING'} as const;
export type MerchantLogoStatus = (typeof MERCHANT_LOGO_STATUSES)[keyof typeof MERCHANT_LOGO_STATUSES];

@Entity('merchant_logos')
@Index('idx_merchant_logos_domain', ['domain'], {unique: true})
export class MerchantLogo {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({type: 'varchar', length: 253})
	domain: string;

	@Column({type: 'varchar', length: 16, default: 'PENDING'})
	status: MerchantLogoStatus;

	@Column({type: 'jsonb', default: () => "'[]'"})
	siteNames: string[];

	@Column({type: 'text', nullable: true})
	siteDescription: string | null;

	@Column({type: 'varchar', length: 35, nullable: true})
	siteLanguage: string | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	siteTextVersion: string | null;

	@Column({type: 'bytea', nullable: true, select: false})
	image: Buffer | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	version: string | null;

	@Column({type: 'text', nullable: true})
	sourceUrl: string | null;

	@Column({type: 'int', nullable: true})
	sourceSize: number | null;

	@Column({type: 'boolean', default: false})
	homepageLoaded: boolean;

	@Column({type: 'boolean', default: false})
	monochrome: boolean;

	@Column({type: 'varchar', length: 7, nullable: true})
	mainColor: string | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	mainColorVersion: string | null;

	@Column({type: 'int', default: 0})
	attempts: number;

	@Column({type: 'timestamptz', nullable: true})
	retryAfter: Date | null;

	@Column({type: 'timestamptz', nullable: true})
	fetchedAt: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
