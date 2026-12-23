import {Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import type {CsvLayout} from '../parsers/tables/csv-layout';

@Entity('bank_import_layouts')
@Index('idx_bank_import_layouts_account_created', ['accountId', 'createdAt'])
export class BankImportLayout {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_import_layouts'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_import_layouts_account'})
	account?: Account;

	@Column({type: 'jsonb'})
	layout: CsvLayout;

	@Column({type: 'varchar', length: 60})
	bankName: string;

	@Column({type: 'varchar', length: 64, nullable: true})
	bankId: string | null;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}

export function savedLayoutId(rowId: string): string {
	return `learned-${rowId}`;
}
