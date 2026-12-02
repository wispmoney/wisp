import {Check, Column, Entity, PrimaryColumn, UpdateDateColumn} from 'typeorm';

/** Settings the operator changes while the app runs: one row, id 1, created with the column defaults when first read. */
@Entity('operator_settings')
@Check('chk_operator_settings_single_row', '"id" = 1')
export class OperatorSettings {
	@PrimaryColumn({type: 'smallint', default: 1, primaryKeyConstraintName: 'pk_operator_settings'})
	id: number;

	/** Sign-ups allowed per day (Amsterdam time) before sign-up pauses until midnight; 0 closes sign-up. */
	@Column({type: 'integer', default: 100})
	signUpDailyLimit: number;

	/** The support banner every owner sees on Help and in Settings; empty means none. */
	@Column({type: 'text', default: ''})
	supportBanner: string;

	@UpdateDateColumn({type: 'timestamptz'})
	updatedAt: Date;
}
