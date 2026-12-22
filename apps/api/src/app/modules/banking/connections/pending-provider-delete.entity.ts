import {Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn} from 'typeorm';

export const PROVIDER_DELETE_KINDS = ['session', 'connection', 'user'] as const;
export type ProviderDeleteKind = (typeof PROVIDER_DELETE_KINDS)[number];

@Entity('pending_provider_deletes')
@Index('idx_pending_provider_deletes_due', ['nextTryAt'], {where: '"givenUpAt" IS NULL'})
export class PendingProviderDelete {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_pending_provider_deletes'})
	id: string;

	@Column({type: 'varchar', length: 32})
	provider: string;

	@Column({type: 'varchar', length: 16})
	kind: ProviderDeleteKind;

	@Column({type: 'text'})
	reference: string;

	@Column({type: 'integer', default: 0})
	tries: number;

	@Column({type: 'timestamptz'})
	nextTryAt: Date;

	@Column({type: 'timestamptz', nullable: true})
	givenUpAt: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
