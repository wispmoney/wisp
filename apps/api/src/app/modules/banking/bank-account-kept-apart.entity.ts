import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankAccount} from './bank-account.entity';

/**
 * An imported-files account and a synced account the owner chose not to join, so the pair is never offered again. It
 * goes with either account.
 */
@Entity('bank_account_kept_apart')
@Index('idx_bank_account_kept_apart_account', ['accountId'])
export class BankAccountKeptApart {
	@PrimaryColumn({type: 'uuid', primaryKeyConstraintName: 'pk_bank_account_kept_apart'})
	importedBankAccountId: string;

	@PrimaryColumn({type: 'uuid', primaryKeyConstraintName: 'pk_bank_account_kept_apart'})
	syncedBankAccountId: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_account_kept_apart_account'})
	account?: Account;

	@ManyToOne(() => BankAccount, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({
		name: 'importedBankAccountId',
		foreignKeyConstraintName: 'fk_bank_account_kept_apart_imported',
	})
	importedBankAccount?: BankAccount;

	@ManyToOne(() => BankAccount, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'syncedBankAccountId', foreignKeyConstraintName: 'fk_bank_account_kept_apart_synced'})
	syncedBankAccount?: BankAccount;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
