import {Inject, Injectable} from '@nestjs/common';
import type {BankLogo} from '@wisp/contracts';
import Redis from 'ioredis';
import {createHash} from 'node:crypto';

import {REDIS} from '@core/redis/redis.constants';

import {AspspCatalogService} from '../connections/aspsp-catalog.service';
import {bankLogoError} from '../errors/banking.error';
import {MerchantSiteFetcher} from '../merchant-logos/merchant-site-fetcher';
import {EnableBankingAspsp} from '../sync/enable-banking.types';
import {BANK_LOGO_VERSION, convertBankLogo} from './bank-logo';
import {bankLogoReference} from './bank-logo-reference';
import {LogoCache, shareInFlight} from './logo-cache';

const DAY = 86400;
const PREFIX = `bank-logo:${BANK_LOGO_VERSION}:`;
const bankLogoNotFound = () => bankLogoError(404, 'bank_logo_not_found');

const MAX_CONCURRENT_LOGO_LOADS = 4;

@Injectable()
export class BankLogoService {
	private readonly cache: LogoCache;
	private readonly fetcher = new MerchantSiteFetcher();
	private readonly sourceHashes = new Map<string, Promise<string>>();
	private readonly catalogues = new Map<string, Promise<EnableBankingAspsp[]>>();
	private active = 0;
	private readonly waiting: (() => void)[] = [];

	constructor(
		@Inject(REDIS) private readonly redis: Redis,
		private readonly catalog: AspspCatalogService,
	) {
		this.cache = new LogoCache(redis);
	}

	async getMetadata(country: string, name: string): Promise<BankLogo> {
		const hash = await this.getSourceHash(country, name);
		return {url: `${bankLogoReference(name, country).metadataUrl}/${BANK_LOGO_VERSION}/${hash}`};
	}

	async getImage(country: string, name: string, algorithm: string, hash: string): Promise<Buffer> {
		if (algorithm !== BANK_LOGO_VERSION || !/^[0-9a-f]{64}$/.test(hash)) throw bankLogoNotFound();
		let bytes = await this.cache.get(PREFIX, hash);
		if (!bytes) {
			if ((await this.getSourceHash(country, name)) !== hash) throw bankLogoNotFound();
			bytes = await this.cache.get(PREFIX, hash);
		}
		if (!bytes) throw bankLogoNotFound();
		return bytes;
	}

	private async getSourceHash(country: string, name: string): Promise<string> {
		if (!/^[A-Z]{2}$/.test(country) || !name || name.length > 512) throw bankLogoNotFound();
		try {
			const banks = await shareInFlight(this.catalogues, country, () => this.catalog.getAspsps(country));
			const source = banks.find(
				(bank) => bank.country === country && bank.name === name && bank.logoUrl,
			)?.logoUrl;
			if (!source) throw bankLogoNotFound();
			return await shareInFlight(this.sourceHashes, source, () => this.loadSource(source));
		} catch {
			throw bankLogoNotFound();
		}
	}

	private async loadSource(source: string): Promise<string> {
		const sourceKey = `bank-logo:source:${createHash('sha256').update(source).digest('hex')}`;
		const previous = await this.redis.get(sourceKey);
		if (previous && (await this.cache.has(PREFIX, previous))) return previous;
		if (this.active >= MAX_CONCURRENT_LOGO_LOADS) await new Promise<void>((resolve) => this.waiting.push(resolve));
		this.active++;
		try {
			const {bytes} = await this.fetcher.fetch(source, {accept: 'image/*', maxBytes: 1024 * 1024});
			const hash = createHash('sha256').update(bytes).digest('hex');
			await this.cache.getOrCreate(PREFIX, hash, () => convertBankLogo(bytes));
			await this.redis.set(sourceKey, hash, 'EX', DAY);
			return hash;
		} finally {
			this.active--;
			this.waiting.shift()?.();
		}
	}
}
