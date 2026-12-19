import {TAG_NAME_MAX_LENGTH, type TagColor} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique} from 'typeorm';

import {Account} from '@modules/account/account.entity';

@Entity('tags')
@Unique('uq_tags_account_name', ['accountId', 'name'])
export class Tag {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId'})
	account: Account;

	@Column({type: 'varchar', length: TAG_NAME_MAX_LENGTH})
	name: string;

	// apps/api/docs/migrations-and-image.md, "Migrations": the previous image creates tags without a colour.
	@Column({type: 'varchar', length: 16, default: 'blue'})
	color: TagColor;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
