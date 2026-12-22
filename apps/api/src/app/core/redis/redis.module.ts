import {Module} from '@nestjs/common';
import Redis from 'ioredis';

import {ConfigurationService} from '@core/config/config.service';

import {REDIS, REDIS_CONNECTION_OPTIONS} from './redis.constants';
import {RedisService} from './redis.service';

@Module({
	providers: [
		RedisService,
		{
			provide: REDIS,
			inject: [ConfigurationService],
			useFactory: (config: ConfigurationService) => new Redis(config.get('REDIS_URL'), REDIS_CONNECTION_OPTIONS),
		},
	],
	exports: [REDIS],
})
export class RedisModule {}
