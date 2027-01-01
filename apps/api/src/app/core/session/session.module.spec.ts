import {MiddlewareConsumer} from '@nestjs/common';
import {RedisStore} from 'connect-redis';
import Redis from 'ioredis';

import {configurationWith} from '../../../../test/fixtures/configuration.fixture';
import {SessionMiddleware} from './session.middleware';
import {SessionModule} from './session.module';
import {SessionService} from './session.service';

jest.mock('connect-redis', () => ({
	RedisStore: jest.fn().mockImplementation((options: {client: Redis; prefix?: string}) => ({
		on: jest.fn(),
		prefix: options.prefix,
	})),
}));

describe('SessionModule', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('uses the configured Redis prefix for session storage', async () => {
		const redisClient = {} as Redis;
		const config = configurationWith({
			NODE_ENV: 'test',
			SESSION_SECRET: 'test-secret',
			SESSION_EXPIRATION: '7d',
			SESSION_REDIS_KEY: 'wisp:session',
		});
		const forRoutes = jest.fn();
		const consumer = {
			apply: jest.fn().mockReturnValue({forRoutes}),
		} as unknown as MiddlewareConsumer;

		const sessionMiddleware = new SessionMiddleware({} as SessionService);
		new SessionModule(redisClient, config, sessionMiddleware).configure(consumer);

		expect(RedisStore).toHaveBeenCalledWith({
			client: redisClient,
			prefix: 'wisp:session:',
			ttl: 86_400,
			disableTouch: true,
		});
		expect(forRoutes).toHaveBeenCalledWith('*');
	});
});
