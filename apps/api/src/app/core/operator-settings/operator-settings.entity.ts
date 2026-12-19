import {Check, Column, Entity, PrimaryColumn, UpdateDateColumn} from 'typeorm';

@Entity('operator_settings')
@Check('chk_operator_settings_single_row', '"id" = 1')
export class OperatorSettings {
	@PrimaryColumn({type: 'smallint', default: 1, primaryKeyConstraintName: 'pk_operator_settings'})
	id: number;

	@Column({type: 'integer', default: 100})
	signUpDailyLimit: number;

	@Column({type: 'text', default: ''})
	supportBanner: string;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
