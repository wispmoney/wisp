import {Inject, Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankLogo} from '@wisp/contracts';
import Redis from 'ioredis';
import {createHash} from 'node:crypto';
import {LessThan, Repository} from 'typeorm';

import {safeErrorName} from '@core/errors/safe-error-name';
import {REDIS} from '@core/redis/redis.constants';

import {AspspCatalogService} from '../connections/aspsp-catalog.service';
import {bankLogoError} from '../errors/banking.error';
import {MerchantSiteFetcher} from '../merchant-logos/merchant-site-fetcher';
import {EnableBankingAspsp} from '../sync/enable-banking.types';
import {BANK_LOGO_VERSION, convertBankLogo} from './bank-logo';
import {bankLogoReference} from './bank-logo-reference';
import {LogoCache, shareInFlight} from './logo-cache';
import {StoredBankLogo} from './stored-bank-logo.entity';

const DAY = 86400;
const cachePrefix = (converter: string) => `bank-logo:${converter}:`;
const PREFIX = cachePrefix(BANK_LOGO_VERSION);
const bankLogoNotFound = () => bankLogoError(404, 'bank_logo_not_found');

const MAX_CONCURRENT_LOGO_LOADS = 4;

@Injectable()
export class BankLogoService {
	private readonly logger = new Logger(BankLogoService.name);
	private readonly cache: LogoCache;
	private readonly fetcher = new MerchantSiteFetcher();
	private readonly sourceHashes = new Map<string, Promise<string>>();
	private readonly catalogues = new Map<string, Promise<EnableBankingAspsp[]>>();
	private active = 0;
	private readonly waiting: (() => void)[] = [];

	constructor(
		@Inject(REDIS) private readonly redis: Redis,
		private readonly catalog: AspspCatalogService,
		@InjectRepository(StoredBankLogo) private readonly logos: Repository<StoredBankLogo>,
	) {
		this.cache = new LogoCache(redis);
	}

	async getMetadata(country: string, name: string): Promise<BankLogo> {
		const {converter, sourceHash} = await this.getLogo(country, name);
		return {url: `${bankLogoReference(name, country).metadataUrl}/${converter}/${sourceHash}`};
	}

	async getImage(country: string, name: string, algorithm: string, hash: string): Promise<Buffer> {
		if (!/^[a-z0-9-]{1,16}$/.test(algorithm) || !/^[0-9a-f]{64}$/.test(hash)) throw bankLogoNotFound();
		const cached = await this.cache.get(cachePrefix(algorithm), hash);
		if (cached) return cached;
		const logo = await this.getLogo(country, name);
		if (logo.converter !== algorithm || logo.sourceHash !== hash) throw bankLogoNotFound();
		return logo.image;
	}

	private async getLogo(country: string, name: string): Promise<StoredBankLogo> {
		if (!/^[A-Z]{2}$/.test(country) || !name || name.length > 512 || name.includes('\0')) throw bankLogoNotFound();
		const stored = await this.logos.findOneBy({country, name});
		if (!stored) return this.loadLogo(country, name);
		void this.refreshDaily(stored);
		return stored;
	}

	private async refreshDaily(stored: StoredBankLogo): Promise<void> {
		const {country, name, image, converter, sourceHash, checkedAt} = stored;
		const due = new Date(Date.now() - DAY * 1000);
		if (checkedAt >= due) return;
		try {
			const claimed = await this.logos.update({country, name, checkedAt: LessThan(due)}, {checkedAt: new Date()});
			if (!claimed.affected) return;
			await this.cache.getOrCreate(cachePrefix(converter), sourceHash, () => Promise.resolve(image));
			await this.loadLogo(country, name);
		} catch (error) {
			this.logger.warn(`Bank logo refresh failed: ${safeErrorName(error)}`);
		}
	}

	private async loadLogo(country: string, name: string): Promise<StoredBankLogo> {
		const sourceHash = await this.getSourceHash(country, name);
		const image = await this.cache.get(PREFIX, sourceHash);
		if (!image) throw bankLogoNotFound();
		const logo = {country, name, image, converter: BANK_LOGO_VERSION, sourceHash, checkedAt: new Date()};
		await this.logos.upsert(logo, ['country', 'name']);
		return logo;
	}

	private async getSourceHash(country: string, name: string): Promise<string> {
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
