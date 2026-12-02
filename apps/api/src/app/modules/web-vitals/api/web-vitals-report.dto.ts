import {
	WEB_VITALS_ROUTE_MAX_LENGTH,
	WEB_VITAL_METRICS,
	type WebVitalMetric,
	type WebVitalsReport,
} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {
	ArrayMaxSize,
	ArrayMinSize,
	IsArray,
	IsIn,
	IsNumber,
	IsString,
	Max,
	MaxLength,
	Min,
	ValidateNested,
} from 'class-validator';

export class WebVitalSampleDto {
	@IsIn(WEB_VITAL_METRICS)
	metric: WebVitalMetric;

	/** Ten minutes in milliseconds bounds the timings; a layout shift score stays far below it. */
	@IsNumber({allowNaN: false, allowInfinity: false})
	@Min(0)
	@Max(600_000)
	value: number;
}

export class WebVitalsReportDto implements WebVitalsReport {
	@IsString()
	@MaxLength(WEB_VITALS_ROUTE_MAX_LENGTH)
	route: string;

	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(WEB_VITAL_METRICS.length)
	@ValidateNested({each: true})
	@Type(() => WebVitalSampleDto)
	samples: WebVitalSampleDto[];
}
