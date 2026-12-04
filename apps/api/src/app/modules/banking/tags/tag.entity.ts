import {TAG_NAME_MAX_LENGTH, type TagColor} from '@wisp/contracts';
import {Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique} from 'typeorm';

import {Account} from '@modules/account/account.entity';

/** One of the owner's own tags. Names are unique per owner in any letter case, which `TagService` checks. */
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

	/** One of `TAG_COLORS`, which the request DTOs check. The default lets an API image older than the column create tags. */
	@Column({type: 'varchar', length: 16, default: 'blue'})
	color: TagColor;

	@CreateDateColumn({type: 'timestamptz'})
	createdAt: Date;
}
