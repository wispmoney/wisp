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

/**
 * `AUTOMATIC`: every account held one currency, so Wisp used it. `SETUP_PENDING`: accounts hold several currencies
 * and the owner has not chosen yet (`baseCurrency` keeps an automatic one meanwhile). `CONFIRMED`: the owner chose.
 */
export const BASE_CURRENCY_STATES = ['AUTOMATIC', 'SETUP_PENDING', 'CONFIRMED'] as const;
export type BaseCurrencyState = (typeof BASE_CURRENCY_STATES)[number];

@Entity('accounts')
@Unique('index_accounts_unique_email', ['email'])
@Check('chk_accounts_month_start_day', '"monthStartDay" BETWEEN 1 AND 31')
export class Account {
	@PrimaryGeneratedColumn('uuid')
	@Expose()
	id: string;

	@Column({type: 'varchar', length: 255})
	@Expose()
	name: string;

	@Index()
	@Column({type: 'varchar', length: 255})
	@Expose()
	email: string;

	@Column({type: 'boolean', default: false})
	@Expose()
	isEmailVerified: boolean;

	/** The reporting currency: what `amountInBaseCurrency` and every combined total are in. */
	@Column({type: 'varchar', length: 3, nullable: true})
	baseCurrency: string | null;

	/** How `baseCurrency` was set; null while it never was (`ReportingCurrencyService`). */
	@Column({type: 'varchar', length: 16, nullable: true})
	baseCurrencyState: BaseCurrencyState | null;

	/** Bumped when a change of `baseCurrency` leaves amounts to convert; it clears every converted amount. */
	@Column({type: 'integer', default: 0})
	baseCurrencyRevision: number;

	/** The `baseCurrencyRevision` the conversion job last finished a pass for; totals are ready when they match. */
	@Column({type: 'integer', default: 0})
	baseAmountsRevision: number;

	/** IANA name of the owner's local time zone: alert quiet hours and the MCP default date follow it. */
	@Column({type: 'varchar', length: 64, default: APP_TIME_ZONE})
	timeZone: string;

	/**
	 * Whether the account may connect banks and sync them. Without it the account imports files only; new accounts
	 * take `BANK_SYNC_DEFAULT` (`AccountService.save`), and `BankSyncCapabilityService` switches it.
	 */
	@Column({type: 'boolean', default: false})
	bankSyncEnabled: boolean;

	/**
	 * Whether new transactions go to the AI provider to be categorized (`CategorizationScheduler`). Off, they stay
	 * uncategorized; categories already given stay. The column mapper and merchant logos do not read it.
	 */
	@Column({type: 'boolean', default: true})
	aiCategorizationEnabled: boolean;

	/**
	 * The AI allowance's rows left as last written, and the day (Amsterdam time) it was written; the refill since is
	 * added on read (`AiLimitsService`). Both null while the account never used any: its allowance is full.
	 */
	@Column({type: 'integer', nullable: true})
	aiAllowanceBalance: number | null;

	@Column({type: 'date', nullable: true})
	aiAllowanceUpdatedOn: string | null;

	/** Home asks to set an import reminder; the migration that added it turned it off for older accounts. */
	@Column({type: 'boolean', default: true})
	importReminderStep: boolean;

	/** The day of the month the owner's months start on, 1 to 31; reports with a report scope follow it. */
	@Column({type: 'smallint', default: 1})
	monthStartDay: number;

	/** The `?ref=` the account signed up with: where its owner heard of Wisp. Null when untagged. */
	@Column({type: 'varchar', length: 64, nullable: true})
	signUpRef: string | null;

	/** The host of the site that sent the owner to sign-up, never the page; null when none was known. */
	@Column({type: 'varchar', length: 255, nullable: true})
	signUpReferrer: string | null;

	@Column({type: 'varchar', length: 255})
	@Exclude()
	password: string;

	/** When the password was last set; null for an account whose password was set before Wisp kept this. */
	@Column({type: 'timestamptz', nullable: true})
	passwordChangedAt: Date | null;

	/** The authenticator app's TOTP secret, encrypted (`TwoFactorService`); null while two-factor authentication is off. */
	@Column({type: 'varchar', length: 255, nullable: true})
	@Exclude()
	twoFactorSecret: string | null;

	/** SHA-256 hashes of the unused backup codes; a used code leaves the list. */
	@Column({type: 'text', array: true, default: () => "'{}'"})
	@Exclude()
	twoFactorBackupCodeHashes: string[];

	/** The TOTP time step of the last accepted code, so a code works once. */
	@Column({type: 'bigint', nullable: true})
	@Exclude()
	twoFactorLastStep: string | null;

	/** May open the operator stats page, with two-factor authentication. Set only by ops, never through the API. */
	@Column({type: 'boolean', default: false})
	isOperator: boolean;

	/** Left out of every account count, and of the anonymous tally when deleted: the owner's and test accounts. */
	@Column({type: 'boolean', default: false})
	notCounted: boolean;

	/** The last day (Amsterdam time) a signed-in session used the app (`AccountVisitService`). */
	@Column({type: 'date', nullable: true})
	lastVisitOn: string | null;

	/**
	 * The day (Amsterdam time) of the account's first completed file import: its activation. Set once and never
	 * cleared, so removing that import or its account keeps it.
	 */
	@Column({type: 'date', nullable: true})
	firstImportOn: string | null;

	/**
	 * The day an account's unused time can start from, at the earliest: its sign-up day, or for accounts older than
	 * the inactive-account rule, the day the rule began, since no visit was stored before (`InactiveAccountService`).
	 */
	@Column({type: 'date', default: () => 'CURRENT_DATE'})
	inactivityCountsFrom: string;

	/** The day the first warning before an inactive-account deletion went out; a later visit or import voids it. */
	@Column({type: 'date', nullable: true})
	inactivityFirstWarningOn: string | null;

	/** The day the second and last warning went out, for the first warning it follows. */
	@Column({type: 'date', nullable: true})
	inactivitySecondWarningOn: string | null;

	@CreateDateColumn({type: 'timestamp'})
	@Expose()
	createdAt: Date;

	@UpdateDateColumn()
	@Expose()
	updatedAt: Date;
}
