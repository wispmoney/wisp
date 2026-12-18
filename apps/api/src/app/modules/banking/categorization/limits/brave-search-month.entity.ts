import {Column, Entity, PrimaryColumn} from 'typeorm';

import type {AiPlan} from './ai-allowance';

@Entity('brave_search_months')
export class BraveSearchMonth {
	@PrimaryColumn({type: 'character', length: 7, primaryKeyConstraintName: 'pk_brave_search_months'})
	month: string;

	@PrimaryColumn({type: 'character varying', length: 16, primaryKeyConstraintName: 'pk_brave_search_months'})
	plan: AiPlan;

	@Column({type: 'integer'})
	count: number;
}
