import type {WebVitalMetric} from '@wisp/contracts';
import {Column, Entity, Index, PrimaryGeneratedColumn} from 'typeorm';

@Entity('web_vital_samples')
@Index('idx_web_vital_samples_day', ['day'])
export class WebVitalSample {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_web_vital_samples'})
	id: string;

	@Column({type: 'varchar', length: 200})
	route: string;

	@Column({type: 'varchar', length: 8})
	metric: WebVitalMetric;

	/** Milliseconds, or the layout shift score for CLS. */
	@Column({type: 'double precision'})
	value: number;

	@Column({type: 'date'})
	day: string;
}
