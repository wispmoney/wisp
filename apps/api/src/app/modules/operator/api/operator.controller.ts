import {Body, Controller, Get, HttpCode, Patch, Put, UseGuards} from '@nestjs/common';
import {
	type NotCountedRequest,
	type NotCountedResult,
	type OperatorAiSpend,
	type OperatorBanks,
	type OperatorChanges,
	type OperatorControlSettings,
	type OperatorControlSettingsUpdate,
	type OperatorStats,
	type OperatorWebVitals,
	notCountedRequestSchema,
	operatorControlSettingsUpdateSchema,
} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';
import {WebVitalsService} from '@modules/web-vitals/web-vitals.service';

import {OperatorControlsService} from '../operator-controls.service';
import {OperatorPanelsService} from '../operator-panels.service';
import {OperatorStatsService} from '../operator-stats.service';
import {OperatorGuard} from '../operator.guard';

@Controller('operator')
@UseGuards(OperatorGuard)
export class OperatorController {
	constructor(
		private readonly statsService: OperatorStatsService,
		private readonly webVitals: WebVitalsService,
		private readonly controls: OperatorControlsService,
		private readonly panels: OperatorPanelsService,
	) {}

	@Get('stats')
	stats(): Promise<OperatorStats> {
		return this.statsService.stats();
	}

	@Get('web-vitals')
	webVitalsStats(): Promise<OperatorWebVitals> {
		return this.webVitals.p75ByRoute();
	}

	@Get('ai-spend')
	aiSpend(): Promise<OperatorAiSpend> {
		return this.panels.aiSpend();
	}

	@Get('banks')
	banks(): Promise<OperatorBanks> {
		return this.panels.banks();
	}

	@Get('settings')
	settings(): Promise<OperatorControlSettings> {
		return this.controls.settings();
	}

	@Patch('settings')
	updateSettings(
		@CurrentAccount() operator: Account,
		@Body(new ZodValidationPipe(operatorControlSettingsUpdateSchema)) dto: OperatorControlSettingsUpdate,
	): Promise<OperatorControlSettings> {
		return this.controls.updateSettings(operator.id, dto);
	}

	@Put('not-counted')
	@HttpCode(200)
	setNotCounted(
		@CurrentAccount() operator: Account,
		@Body(new ZodValidationPipe(notCountedRequestSchema)) dto: NotCountedRequest,
	): Promise<NotCountedResult> {
		return this.controls.setNotCounted(operator.id, dto);
	}

	@Get('changes')
	changes(): Promise<OperatorChanges> {
		return this.controls.changes();
	}
}
