import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {createConnection} from 'node:net';

import {REDIS} from '@core/redis/redis.constants';

import {getApp} from '../setup/e2e.setup';
import {sessionKeyPrefix} from './redis-hold';
import {waitFor} from './wait-utils';

export async function expectSessionsUntouched(operation: () => Promise<void>): Promise<void> {
	const redis = getApp().get<Redis>(REDIS);
	const prefix = sessionKeyPrefix();
	const snapshot = async () => {
		const keys = (await redis.keys(`${prefix}*`)).sort();
		return Promise.all(
			keys.map(async (key) => ({
				key,
				value: await redis.get(key),
				expires: await redis.call('PEXPIRETIME', key),
			})),
		);
	};
	const before = await snapshot();
	const sessionCommands: string[] = [];
	const lastCommand = randomUUID();
	let sawLastCommand = false;
	const monitor = await monitorRedis(redis, (args) => {
		if (args.some((arg) => arg.startsWith(prefix))) sessionCommands.push(args[0]);
		if (args.includes(lastCommand)) sawLastCommand = true;
	});
	try {
		await operation();
		await redis.echo(lastCommand);
		await waitFor(
			async () => sawLastCommand || monitor.dropped(),
			(done) => done,
		);
		expect(monitor.dropped()).toBe(false);
		expect(sessionCommands).toEqual([]);
	} finally {
		monitor.stop();
	}
	expect(await snapshot()).toEqual(before);
}

/**
 * ioredis: monitor() raises a command queue error when a monitored line arrives in the same read as the MONITOR
 * reply.
 */
function monitorRedis(redis: Redis, onCommand: (args: string[]) => void) {
	return new Promise<{stop: () => void; dropped: () => boolean}>((resolve, reject) => {
		const socket = createConnection({host: redis.options.host, port: redis.options.port!});
		let buffer = '';
		let stopped = false;
		let dropped = false;
		const refuse = (error: Error) => {
			socket.destroy();
			reject(error);
		};
		socket.setEncoding('utf8');
		socket.on('error', refuse);
		socket.on('close', () => {
			dropped = !stopped;
			reject(new Error('Redis closed the MONITOR connection before it started'));
		});
		socket.on('data', (chunk: string) => {
			buffer += chunk;
			for (let lineEnd = buffer.indexOf('\r\n'); lineEnd >= 0; lineEnd = buffer.indexOf('\r\n')) {
				const line = buffer.slice(0, lineEnd);
				buffer = buffer.slice(lineEnd + 2);
				if (line === '+OK')
					resolve({
						stop: () => {
							stopped = true;
							socket.destroy();
						},
						dropped: () => dropped,
					});
				else if (line.startsWith('-')) refuse(new Error(`Redis refused MONITOR: ${line}`));
				else
					onCommand([...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, arg]) => arg.replace(/\\(.)/g, '$1')));
			}
		});
		socket.write('MONITOR\r\n');
	});
}
