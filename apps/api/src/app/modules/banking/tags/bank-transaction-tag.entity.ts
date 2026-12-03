import {Entity, Index, JoinColumn, ManyToOne, PrimaryColumn} from 'typeorm';

import {BankTransaction} from '../bank-transaction.entity';
import {Tag} from './tag.entity';

/** A tag on a transaction; deleting either removes it. Both belong to the same owner, which every write checks. */
@Entity('bank_transaction_tags')
@Index('idx_bank_transaction_tags_tag', ['tagId'])
export class BankTransactionTag {
	@PrimaryColumn({type: 'uuid'})
	transactionId: string;

	@PrimaryColumn({type: 'uuid'})
	tagId: string;

	@ManyToOne(() => BankTransaction, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'transactionId'})
	transaction: BankTransaction;

	@ManyToOne(() => Tag, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'tagId'})
	tag: Tag;
}
