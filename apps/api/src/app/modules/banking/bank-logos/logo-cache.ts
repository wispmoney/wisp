import {StreamableFile} from '@nestjs/common';
import {Response} from 'express';
import Redis from 'ioredis';

const TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_ENTRIES = 256;
const STORE_IMAGE = `
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
local now = redis.call('TIME')
redis.call('ZADD', KEYS[2], now[1] * 1000000 + now[2], KEYS[1])
local overflow = redis.call('ZCARD', KEYS[2]) - tonumber(ARGV[3])
if overflow > 0 then
 local oldest = redis.call('ZRANGE', KEYS[2], 0, overflow - 1)
 for _, key in ipairs(oldest) do
  redis.call('DEL', key)
  redis.call('ZREM', KEYS[2], key)
 end
end
redis.call('EXPIRE', KEYS[2], ARGV[2])
return 1
`;

export async function shareInFlight<T>(
	inFlight: Map<string, Promise<T>>,
	key: string,
	start: () => Promise<T>,
): Promise<T> {
	const pending = inFlight.get(key);
	if (pending) return pending;
	const work = start();
	inFlight.set(key, work);
	try {
		return await work;
	} finally {
		inFlight.delete(key);
	}
}

export function immutablePng(response: Response, image: Buffer): StreamableFile {
	response.set({
		'Cache-Control': 'private, max-age=31536000, immutable',
		'Cross-Origin-Resource-Policy': 'same-site',
	});
	return new StreamableFile(image, {type: 'image/png', length: image.length});
}

export class LogoCache {
	private readonly inFlight = new Map<string, Promise<Buffer>>();
	constructor(private readonly redis: Redis) {}

	get(prefix: string, hash: string): Promise<Buffer | null> {
		return this.redis.getBuffer(prefix + hash);
	}

	async has(prefix: string, hash: string): Promise<boolean> {
		return (await this.redis.exists(prefix + hash)) > 0;
	}

	getOrCreate(prefix: string, hash: string, create: () => Promise<Buffer>): Promise<Buffer> {
		return shareInFlight(this.inFlight, prefix + hash, () => this.loadOrCreate(prefix, hash, create));
	}

	private async loadOrCreate(prefix: string, hash: string, create: () => Promise<Buffer>) {
		const cached = await this.get(prefix, hash);
		if (cached) return cached;
		const bytes = await create();
		await this.redis.eval(STORE_IMAGE, 2, prefix + hash, `${prefix}index`, bytes, TTL_SECONDS, MAX_ENTRIES);
		return bytes;
	}
}
