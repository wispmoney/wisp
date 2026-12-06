import {Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn} from 'typeorm';

/** What a pending provider delete removes at the provider. */
export const PROVIDER_DELETE_KINDS = ['session', 'connection', 'user'] as const;
export type ProviderDeleteKind = (typeof PROVIDER_DELETE_KINDS)[number];

/**
 * A reference at a bank data provider that Wisp no longer keeps anywhere else and that the provider has not yet
 * confirmed deleted. It has no foreign key: it outlives the connection and the account it came from.
 */
@Entity('pending_provider_deletes')
@Index('idx_pending_provider_deletes_due', ['nextTryAt'], {where: '"givenUpAt" IS NULL'})
export class PendingProviderDelete {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_pending_provider_deletes'})
	id: string;

	/** A `BANK_CONNECTION_PROVIDERS` value. */
	@Column({type: 'varchar', length: 32})
	provider: string;

	@Column({type: 'varchar', length: 16})
	kind: ProviderDeleteKind;

	/** The provider's id for it, encrypted with `BankingEncryptionService`. */
	@Column({type: 'text'})
	reference: string;

	/** Retries made after the first delete, which runs when the reference is dropped. */
	@Column({type: 'integer', default: 0})
	tries: number;

	@Column({type: 'timestamptz'})
	nextTryAt: Date;

	/** Set after the last retry fails; the row stays so the operator can find the reference. */
	@Column({type: 'timestamptz', nullable: true})
	givenUpAt: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
