import {Inject, Injectable, OnModuleDestroy} from '@nestjs/common';
import Redis from 'ioredis';

import {REDIS} from './redis.constants';

@Injectable()
export class RedisService implements OnModuleDestroy {
	constructor(@Inject(REDIS) private readonly client: Redis) {}

	async onModuleDestroy() {
		// ioredis: while Redis is unreachable, QUIT waits behind queued commands that never run.
		if (this.client.status === 'ready') await this.client.quit();
		else this.client.disconnect();
	}
}
