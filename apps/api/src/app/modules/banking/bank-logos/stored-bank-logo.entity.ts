import {Column, Entity, PrimaryColumn} from 'typeorm';

@Entity('bank_logos')
export class StoredBankLogo {
	@PrimaryColumn({type: 'varchar', length: 2, primaryKeyConstraintName: 'pk_bank_logos'})
	country: string;

	@PrimaryColumn({type: 'varchar', length: 512, primaryKeyConstraintName: 'pk_bank_logos'})
	name: string;

	@Column({type: 'bytea'})
	image: Buffer;

	@Column({type: 'varchar', length: 16})
	converter: string;

	@Column({type: 'varchar', length: 64})
	sourceHash: string;

	@Column({type: 'timestamptz'})
	checkedAt: Date;
}
