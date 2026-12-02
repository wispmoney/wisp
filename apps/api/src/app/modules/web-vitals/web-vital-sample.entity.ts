import type {WebVitalMetric} from '@wisp/contracts';
import {Column, Entity, Index, PrimaryGeneratedColumn} from 'typeorm';

/**
 * One real-user measurement from one page load. It has no account id, address or time of day, so it can't be linked
 * back to anyone.
 */
@Entity('web_vital_samples')
@Index('idx_web_vital_samples_day', ['day'])
export class WebVitalSample {
	@PrimaryGeneratedColumn('uuid', {primaryKeyConstraintName: 'pk_web_vital_samples'})
	id: string;

	/** The page's route template, with id-like segments as `$id`. */
	@Column({type: 'varchar', length: 200})
	route: string;

	@Column({type: 'varchar', length: 8})
	metric: WebVitalMetric;

	/** Milliseconds, or the layout shift score for CLS. */
	@Column({type: 'double precision'})
	value: number;

	/** The day it was reported, Amsterdam time. */
	@Column({type: 'date'})
	day: string;
}
