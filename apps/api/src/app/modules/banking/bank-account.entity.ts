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

import {BankConnection} from './bank-connection.entity';
import type {BankIdentity} from './bank-identity';

@Entity('bank_accounts')
@Index('idx_bank_accounts_connection_identification_hash', ['bankConnection', 'identificationHash'])
@Index('idx_bank_accounts_connection_provider_account_id', ['bankConnection', 'providerAccountId'])
export class BankAccount {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@ManyToOne(() => BankConnection, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'bankConnectionId'})
	bankConnection: BankConnection;

	@Column({type: 'varchar', length: 255})
	providerAccountId: string;

	@Column({type: 'text'})
	identificationHash: string;

	@Column({type: 'varchar', length: 255, nullable: true})
	name: string | null;

	@Column({type: 'varchar', length: 255, nullable: true})
	details: string | null;

	@Column({type: 'varchar', length: 255, nullable: true})
	alias: string | null;

	@Column({type: 'varchar', length: 3})
	currency: string;

	@Column({type: 'varchar', length: 32, nullable: true})
	cashAccountType: string | null;

	@Column({type: 'varchar', length: 16, nullable: true})
	usage: string | null;

	@Column({type: 'varchar', length: 255, nullable: true})
	maskedIdentifier: string | null;

	@Column({type: 'varchar', length: 34, nullable: true})
	iban: string | null;

	@Column({type: 'numeric', precision: 20, scale: 8, nullable: true})
	currentBalanceAmount: string | null;

	@Column({type: 'varchar', length: 32, nullable: true})
	currentBalanceType: string | null;

	@Column({type: 'timestamptz', nullable: true})
	balanceUpdatedAt: Date | null;

	/**
	 * A balance the owner entered for an imported-files account, and the day (in their time zone) they entered it.
	 * It anchors the account's balance until a statement states one for a later day (`FileAccountBalanceService`).
	 */
	@Column({type: 'numeric', precision: 20, scale: 8, nullable: true})
	statedBalanceAmount: string | null;

	@Column({type: 'date', nullable: true})
	statedBalanceDate: string | null;

	/**
	 * The bank that holds the account (`bank-identity.ts`): its connection's institution, or for an imported-files
	 * account the bank the owner set, else the evidence of the first import that gave any (a name over a BIC within
	 * that drop); null when nothing says. Exchange legs on the imported-files connection pair only within one.
	 */
	@Column({type: 'varchar', nullable: true})
	bankIdentity: BankIdentity | null;

	/** How the bank a name `bankIdentity` names is spelled for display; null for a BIC or no identity. */
	@Column({type: 'varchar', length: 255, nullable: true})
	bankName: string | null;

	@Column({type: 'boolean', default: true})
	isActive: boolean;

	/**
	 * The owner hid the account: it leaves the account lists and the balance total, and its rows count in no total
	 * (`SQL_COUNTED_IN_TOTALS`); its rows and balance stay. Written only by the owner, through the account's settings.
	 */
	@Column({type: 'boolean', default: false})
	isHidden: boolean;

	/**
	 * The app-time-zone date through which this account's transactions were last fetched completely; null until
	 * the first complete fetch, which then asks the provider for its longest history.
	 */
	@Column({type: 'date', nullable: true})
	transactionsFetchedThrough: string | null;

	/**
	 * The app-time-zone days this account's complete transaction fetches covered without a gap (`sync-coverage.ts`),
	 * both ends included; null until the first complete fetch of a provider that records coverage.
	 */
	@Column({type: 'date', nullable: true})
	syncCoveredFrom: string | null;

	@Column({type: 'date', nullable: true})
	syncCoveredThrough: string | null;

	/** The day of the month an imported-files account's reminder email goes out; null while the reminder is off. */
	@Column({type: 'smallint', nullable: true})
	importReminderDay: number | null;

	/** Reminder emails sent since the account's last import; they stop at `IMPORT_REMINDERS_UNANSWERED_LIMIT`. */
	@Column({type: 'smallint', default: 0})
	importRemindersUnanswered: number;

	@Column({type: 'timestamptz', nullable: true})
	importReminderSentAt: Date | null;

	/** The code in the reminder email's link that turns the reminder off without logging in; set on first turning on. */
	@Index('idx_bank_accounts_import_reminder_token', {unique: true, where: '"importReminderToken" IS NOT NULL'})
	@Column({type: 'varchar', length: 64, nullable: true, select: false})
	importReminderToken: string | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
