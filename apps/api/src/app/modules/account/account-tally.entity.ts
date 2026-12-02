import {Column, Entity, PrimaryGeneratedColumn} from 'typeorm';

/**
 * What a deleted account leaves for the launch counts, written in the deletion's transaction. It has no account id,
 * email, bank data or time of deletion, so it can't be linked back to anyone.
 */
@Entity('account_tallies')
export class AccountTally {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_account_tallies'})
	id: string;

	/** The sign-up `?ref=`, else the referring site's host, else `direct`. */
	@Column({type: 'varchar', length: 255})
	source: string;

	/** Monday of the sign-up week (Amsterdam time). */
	@Column({type: 'date'})
	signUpWeek: string;

	/** Monday of the week of the first file import; null when the account never imported. */
	@Column({type: 'date', nullable: true})
	activationWeek: string | null;

	@Column({type: 'boolean'})
	backInWeekFour: boolean;

	/** Whether the account counted as returning on the day it was deleted. */
	@Column({type: 'boolean'})
	returning: boolean;
}
