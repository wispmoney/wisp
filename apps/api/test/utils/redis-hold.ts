import {jest} from '@jest/globals';
import Redis from 'ioredis';

import {ConfigurationService} from '@core/config/config.service';
import {REDIS} from '@core/redis/redis.constants';

import {getApp} from '../setup/e2e.setup';

type HeldCommand = 'eval' | 'get' | 'hmget' | 'scan' | 'set';

export function sessionKeyPrefix(): string {
	return `${getApp().get(ConfigurationService).get('SESSION_REDIS_KEY')}:`;
}

export function holdRedisCommand(
	command: HeldCommand,
	matches: (args: readonly unknown[]) => boolean,
): {reached: Promise<void>; release: () => void} {
	const redis = getApp().get<Redis>(REDIS);
	const send = redis[command].bind(redis) as (...args: unknown[]) => Promise<unknown>;
	let reach!: () => void;
	const reached = new Promise<void>((resolve) => (reach = resolve));
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let held = false;
	const spy = jest.spyOn(redis, command);
	spy.mockImplementation((async (...args: unknown[]) => {
		if (!held && matches(args)) {
			held = true;
			reach();
			await released;
		}
		return send(...args);
	}) as never);
	return {
		reached,
		release: () => {
			release();
			spy.mockRestore();
		},
	};
}
