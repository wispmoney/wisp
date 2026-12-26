import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {AccountRecordsCopy} from '../transactions/imported-row-records';

export type JoinedRowsBefore = {
	account: Record<string, unknown>;
	importRecords: AccountRecordsCopy;
	keptApart: unknown[];
	seriesHides: unknown[];
	seriesCancellations?: unknown[];
	correctionRows: unknown[];
};

@Entity('bank_account_join_undos')
@Index('idx_bank_account_join_undos_account', ['accountId'])
@Index('idx_bank_account_join_undos_created', ['createdAt'])
export class BankAccountJoinUndo {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_account_join_undos'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_account_join_undos_account'})
	account?: Account;

	@Column({type: 'uuid'})
	importedBankAccountId: string;

	@Column({type: 'uuid'})
	syncedBankAccountId: string;

	@Column({type: 'varchar', length: 64, nullable: true})
	fingerprint: string | null;

	@Column({type: 'jsonb', nullable: true})
	before: JoinedRowsBefore | null;

	@Column({type: 'timestamptz', nullable: true})
	undoneAt: Date | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
