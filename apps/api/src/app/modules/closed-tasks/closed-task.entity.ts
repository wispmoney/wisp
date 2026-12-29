import type {ClosedTaskRequest} from '@wisp/contracts';
import {Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';

type StateOf<Task> = Task extends unknown ? Omit<Task, 'kind' | 'bankConnectionId' | 'bankAccountId'> : never;
export type ClosedTaskState = StateOf<ClosedTaskRequest>;

@Entity('closed_tasks')
@Index('idx_closed_tasks_bank_connection', ['bankConnectionId'])
@Index('idx_closed_tasks_bank_account', ['bankAccountId'])
export class StoredClosedTask {
	@PrimaryColumn({type: 'uuid'})
	accountId: string;

	@ManyToOne(() => Account, {onDelete: 'CASCADE', nullable: false})
	@JoinColumn({name: 'accountId'})
	account: Account;

	@PrimaryColumn({type: 'varchar', length: 16})
	kind: ClosedTaskRequest['kind'];

	// apps/api/docs/closed-tasks.md, "Storage": the bank connection, the bank account, or the account itself.
	@PrimaryColumn({type: 'uuid'})
	subjectId: string;

	@Column({type: 'uuid', nullable: true})
	bankConnectionId: string | null;

	@ManyToOne(() => BankConnection, {onDelete: 'CASCADE', nullable: true})
	@JoinColumn({name: 'bankConnectionId'})
	bankConnection: BankConnection | null;

	@Column({type: 'uuid', nullable: true})
	bankAccountId: string | null;

	@ManyToOne(() => BankAccount, {onDelete: 'CASCADE', nullable: true})
	@JoinColumn({name: 'bankAccountId'})
	bankAccount: BankAccount | null;

	@Column({type: 'jsonb'})
	state: ClosedTaskState;

	@Column({type: 'timestamptz'})
	closedAt: Date;
}
