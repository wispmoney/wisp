import {Controller, Get} from '@nestjs/common';
import type {SupportBanner} from '@wisp/contracts';

import {Public} from '@modules/auth/decorators/public.decorator';

import {OperatorSettingsService} from './operator-settings.service';

@Controller('support-banner')
export class SupportBannerController {
	constructor(private readonly operatorSettings: OperatorSettingsService) {}

	@Get()
	@Public()
	async banner(): Promise<SupportBanner> {
		const {supportBanner} = await this.operatorSettings.get();
		return {text: supportBanner === '' ? null : supportBanner};
	}
}
