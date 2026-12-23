import type {ConfigService} from '@nestjs/config';

import type {Config} from '@core/config/config.schema';
import {ConfigurationService} from '@core/config/config.service';

export function configurationWith(values: Partial<Config>): ConfigurationService {
	const settings = {get: (key: keyof Config) => values[key]} as unknown as ConfigService<Config, true>;
	return new ConfigurationService(settings);
}
