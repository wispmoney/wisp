import {Exclude, Expose} from 'class-transformer';
import {
	Check,
	Column,
	CreateDateColumn,
	Entity,
	Index,
	PrimaryGeneratedColumn,
	Unique,
	UpdateDateColumn,
} from 'typeorm';

import {APP_TIME_ZONE} from '@core/time/app-time-zone';

export type BaseCurrencyState = 'AUTOMATIC' | 'SETUP_PENDING' | 'CONFIRMED';

@Entity('accounts')
@Unique('index_accounts_unique_email', ['email'])
@Check('chk_accounts_month_start_day', '"monthStartDay" BETWEEN 1 AND 31')
export class Account {
	@PrimaryGeneratedColumn('uuid')
	@Expose()
	id: string;

	@Column({type: 'varchar', length: 255, select: false})
	@Exclude()
	name: string;

	@Index()
	@Column({type: 'varchar', length: 255})
	@Expose()
	email: string;

	@Column({type: 'boolean', default: false})
	@Expose()
	isEmailVerified: boolean;

	@Column({type: 'varchar', length: 3, nullable: true})
	baseCurrency: string | null;

	@Column({type: 'varchar', length: 16, nullable: true})
	baseCurrencyState: BaseCurrencyState | null;

	@Column({type: 'integer', default: 0})
	baseCurrencyRevision: number;

	@Column({type: 'integer', default: 0})
	baseAmountsRevision: number;

	@Column({type: 'varchar', length: 64, default: APP_TIME_ZONE})
	timeZone: string;

	@Column({type: 'boolean', default: false})
	bankSyncEnabled: boolean;

	@Column({type: 'boolean', default: true})
	aiCategorizationEnabled: boolean;

	@Column({type: 'integer', nullable: true})
	aiAllowanceBalance: number | null;

	@Column({type: 'date', nullable: true})
	aiAllowanceUpdatedOn: string | null;

	@Column({type: 'boolean', default: true})
	importReminderStep: boolean;

	@Column({type: 'smallint', default: 1})
	monthStartDay: number;

	@Column({type: 'varchar', length: 64, nullable: true})
	signUpRef: string | null;

	@Column({type: 'varchar', length: 255, nullable: true})
	signUpReferrer: string | null;

	@Column({type: 'varchar', length: 255})
	@Exclude()
	password: string;

	@Column({type: 'timestamptz', nullable: true})
	passwordChangedAt: Date | null;

	@Column({type: 'varchar', length: 255, nullable: true})
	@Exclude()
	twoFactorSecret: string | null;

	@Column({type: 'text', array: true, default: () => "'{}'"})
	@Exclude()
	twoFactorBackupCodeHashes: string[];

	@Column({type: 'bigint', nullable: true})
	@Exclude()
	twoFactorLastStep: string | null;

	@Column({type: 'boolean', default: false})
	isOperator: boolean;

	@Column({type: 'boolean', default: false})
	notCounted: boolean;

	@Column({type: 'date', nullable: true})
	lastVisitOn: string | null;

	@Column({type: 'date', nullable: true})
	firstImportOn: string | null;

	@Column({type: 'date', default: () => 'CURRENT_DATE'})
	inactivityCountsFrom: string;

	@Column({type: 'date', nullable: true})
	inactivityFirstWarningOn: string | null;

	@Column({type: 'date', nullable: true})
	inactivitySecondWarningOn: string | null;

	@Column({type: 'timestamptz', nullable: true})
	setupDoneAt: Date | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	statementBankId: string | null;

	@Column({type: 'timestamptz', nullable: true})
	addDataReminderAt: Date | null;

	@CreateDateColumn({type: 'timestamp'})
	@Expose()
	createdAt: Date;

	@UpdateDateColumn()
	@Expose()
	updatedAt: Date;
}
