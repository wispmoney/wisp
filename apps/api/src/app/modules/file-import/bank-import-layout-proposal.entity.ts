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

import type {CsvLayout} from './parsers/csv-layout';

export const LAYOUT_PROPOSAL_STATUSES = ['proposed', 'confirmed', 'rejected', 'failed'] as const;
export type LayoutProposalStatus = (typeof LAYOUT_PROPOSAL_STATUSES)[number];

@Entity('bank_import_layout_proposals')
@Index('idx_bank_import_layout_proposals_account_created', ['accountId', 'createdAt'])
export class BankImportLayoutProposal {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_bank_import_layout_proposals'})
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId', foreignKeyConstraintName: 'fk_bank_import_layout_proposals_account'})
	account?: Account;

	@Column({type: 'varchar', length: 64})
	fileHash: string;

	@Column({type: 'varchar', length: 16})
	status: LayoutProposalStatus;

	@Column({type: 'varchar', length: 32, nullable: true})
	failureCode: string | null;

	@Column({type: 'jsonb', nullable: true})
	headerCells: string[] | null;

	@Column({type: 'jsonb', nullable: true})
	columnShapes: string[] | null;

	@Column({type: 'jsonb', nullable: true})
	layout: CsvLayout | null;

	@Column({type: 'varchar', length: 64, nullable: true})
	bankId: string | null;

	@Column({type: 'boolean', default: false})
	currencyNeeded: boolean;

	@Column({type: 'timestamptz'})
	expiresAt: Date;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
