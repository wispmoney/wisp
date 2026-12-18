import {Column, Entity, PrimaryGeneratedColumn} from 'typeorm';

@Entity('account_tallies')
export class AccountTally {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_account_tallies'})
	id: string;

	@Column({type: 'varchar', length: 255})
	source: string;

	@Column({type: 'date'})
	signUpWeek: string;

	@Column({type: 'date', nullable: true})
	activationWeek: string | null;

	@Column({type: 'boolean'})
	returning: boolean;
}
