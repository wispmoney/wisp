import {Column, Entity, PrimaryColumn} from 'typeorm';

@Entity('sign_up_days')
export class SignUpDay {
	@PrimaryColumn({type: 'date', primaryKeyConstraintName: 'pk_sign_up_days'})
	day: string;

	@Column({type: 'integer'})
	count: number;
}
