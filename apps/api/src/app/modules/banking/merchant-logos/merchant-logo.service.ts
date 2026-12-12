import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, NotFoundException, OnApplicationBootstrap} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {createHash} from 'node:crypto';
import {Brackets, DataSource, In, IsNull, LessThanOrEqual, Or, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {
	FETCH_MERCHANT_LOGO_JOB,
	FILL_MERCHANT_LOGO_COLORS_JOB,
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
	MERCHANT_LOGO_RECONCILE_SCHEDULER_ID,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from '@core/queue/queue.constants';

import {MERCHANT_LOGO_NOT_FOUND} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import {chunkArray, safeErrorName} from '../banking.utils';
import {
	toBankTransactionCategorizationInput,
	toCategorizationSearch,
	toMerchantIdentificationName,
} from '../categorization/bank-transaction-categorization-input';
import {BankTransactionCategorizationUnavailableError} from '../categorization/bank-transaction-categorization.provider';
import {
	MerchantIdentification,
	MerchantIdentificationInput,
} from '../categorization/bank-transaction-categorization.types';
import {
	getMerchantKeyName,
	getMerchantKeysForName,
	isTransferDescriptionMerchantKey,
} from '../categorization/bank-transaction-merchant-key';
import {AiLimitsService} from '../categorization/limits/ai-limits.service';
import {ClaudeBankTransactionCategorizationProvider} from '../categorization/providers/claude-bank-transaction-categorization.provider';
import merchantContract from '../categorization/providers/claude-merchant-contract.json';
import {LogoDevClient} from './logo-dev.client';
import {toMerchantDomain} from './merchant-domain';
import {findLogoColor} from './merchant-logo-color';
import {MERCHANT_LOGO_STATUSES, MerchantLogo} from './merchant-logo.entity';
import {
	Homepage,
	MERCHANT_LOGO_SIZE,
	MIN_ICON_SIZE,
	MerchantLogoImage,
	chooseMerchantLogos,
	encodeMerchantLogo,
	iconCandidates,
	isPlatformDefaultIcon,
	parseHomepage,
	parseManifestIcons,
} from './merchant-site';
import {MerchantSiteFetcher, toPublicHttpsUrl} from './merchant-site-fetcher';
import {MERCHANT_STATUSES, Merchant} from './merchant.entity';

export type IdentifyMerchantsJobData = {merchantIds: string[]};
export type FetchMerchantLogoJobData = {logoId: string};
export type MerchantLogoJobData = IdentifyMerchantsJobData | FetchMerchantLogoJobData | Record<string, never>;

const BATCH_SIZE = merchantContract.maxMerchants;
/** Logos per fill-in job, so merchants and logos waiting in the same queue get their turn between two of them. */
const COLOR_BATCH_SIZE = 20;
const MAX_ATTEMPTS = 3;
const RECONCILE_INTERVAL_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_DELAYS_MS = [DAY_MS, 3 * DAY_MS];
const MISSING_RECHECK_MS = 30 * DAY_MS;
const READY_REFRESH_MS = 180 * DAY_MS;
const HOMEPAGE_BYTES = 512 * 1024;
const MANIFEST_BYTES = 64 * 1024;
const ICON_BYTES = 1024 * 1024;
/** A public favicon service, asked for a site's icon with only its hostname when the site serves none we can use. */
const FAVICON_SERVICE_URL = 'https://icons.duckduckgo.com/ip3/';

const {PENDING, IDENTIFIED, NONE} = MERCHANT_STATUSES;
const WAITING = 'WAITING';
const {READY, MISSING} = MERCHANT_LOGO_STATUSES;

/** A refresh that fails keeps the logo it has and the names that confirmed it. */
function failedFetchStatus(
	logo: Pick<MerchantLogo, 'status'>,
	parked: boolean | undefined,
	exhausted: boolean | undefined,
): MerchantLogo['status'] {
	if (logo.status === READY && !parked) return READY;
	return exhausted ? MISSING : PENDING;
}

/** A logo URL path: the version changes whenever the image does, so browsers can cache it forever. */
function logoPath(id: string, version: string): string {
	return `/merchant-logos/${id}/${version}`;
}

/** Display and merchant spending; recurring detection reads only the stored kind. Categories and merchant keys never read it. */
@Injectable()
export class MerchantLogoService implements OnApplicationBootstrap {
	private readonly logger = new Logger(MerchantLogoService.name);

	constructor(
		@InjectRepository(Merchant) private readonly merchants: Repository<Merchant>,
		@InjectRepository(MerchantLogo) private readonly logos: Repository<MerchantLogo>,
		@InjectRepository(BankTransaction) private readonly transactions: Repository<BankTransaction>,
		@InjectQueue(MERCHANT_LOGO_QUEUE) private readonly queue: Queue<MerchantLogoJobData>,
		private readonly dataSource: DataSource,
		private readonly configurationService: ConfigurationService,
		private readonly provider: ClaudeBankTransactionCategorizationProvider,
		private readonly fetcher: MerchantSiteFetcher,
		private readonly logoDev: LogoDevClient,
		private readonly aiLimits: AiLimitsService,
	) {}

	private isEnabled(): boolean {
		return this.configurationService.get('MERCHANT_LOGOS_ENABLED');
	}

	private canAcquire(): boolean {
		return this.isEnabled() && !this.configurationService.get('MERCHANT_LOGOS_CACHED_ONLY');
	}

	async onApplicationBootstrap(): Promise<void> {
		const scheduled = await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: MERCHANT_LOGO_RECONCILE_SCHEDULER_ID,
				jobName: RECONCILE_MERCHANT_LOGOS_JOB,
				everyMs: RECONCILE_INTERVAL_MS,
			},
			{enabled: this.canAcquire(), configurationService: this.configurationService, logger: this.logger},
		);
		if (this.isEnabled() && this.configurationService.get('NODE_ENV') !== 'test')
			await this.enqueueSafely(FILL_MERCHANT_LOGO_COLORS_JOB);
		if (scheduled) await this.enqueueSafely(RECONCILE_MERCHANT_LOGOS_JOB);
	}

	/** Never fails the sync; the hourly reconcile picks up anything missed, such as a row that stopped being an own transfer. */
	async enqueueForOwnerSafely(accountId: string, transactionIds?: readonly string[]): Promise<void> {
		if (!this.canAcquire()) return;
		try {
			await this.addMerchants(accountId, transactionIds);
			await this.enqueuePendingIdentifications(accountId);
		} catch (error) {
			this.logger.warn(`Merchant logo enqueue failed: ${safeErrorName(error)}`);
		}
	}

	async reconcile(): Promise<void> {
		if (!this.canAcquire()) return;
		const owners: {accountId: string}[] = await this.dataSource.query(
			'SELECT DISTINCT "accountId" FROM bank_connections',
		);
		for (const {accountId} of owners) await this.addMerchants(accountId);
		await this.enqueuePendingIdentifications();
		const due = await this.logos.find({
			select: {id: true},
			where: [{retryAfter: LessThanOrEqual(new Date())}, {status: PENDING, retryAfter: IsNull()}],
			take: 200,
		});
		for (const {id} of due) await this.enqueueLogo(id);
		// During a rollout the previous version's worker can take the start's job without doing it, or store a logo
		// without its colour.
		await this.enqueueSafely(FILL_MERCHANT_LOGO_COLORS_JOB);
	}

	async identifyMerchants(merchantIds: readonly string[]): Promise<void> {
		if (!this.canAcquire()) return;
		const ids = In([...new Set(merchantIds)].slice(0, BATCH_SIZE));
		// A job can name several owners: only the first one's merchants are sent, so the model never sees another
		// account's names, and the rest stay pending for their own batch.
		const found = await this.merchants.find({
			where: {id: ids, status: PENDING, retryAfter: Or(IsNull(), LessThanOrEqual(new Date()))},
			order: {id: 'ASC'},
		});
		const merchants = found.filter(({accountId}) => accountId === found[0]?.accountId);
		// The merchants stay pending, so the hourly reconcile sends them once the pool resets.
		if (merchants.length > 0 && (await this.aiLimits.freePoolStopped(merchants[0].accountId))) return;
		const byId = new Map(merchants.map((merchant) => [merchant.id, merchant]));
		const inputs: MerchantIdentificationInput[] = [];
		for (const merchant of merchants) {
			const input = await this.toIdentificationInput(merchant);
			if (input === WAITING) continue;
			if (input) inputs.push(input);
			else
				await this.merchants.update(
					{id: merchant.id, accountId: merchant.accountId, status: PENDING},
					{status: NONE},
				);
		}
		if (!inputs.length) return;
		let results;
		try {
			results = await this.provider.identifyMerchants(inputs, merchants[0].accountId);
		} catch (error) {
			// Both routes unavailable: stay pending for the hourly retry. Anything else counts as a failed attempt.
			if (error instanceof BankTransactionCategorizationUnavailableError) return;
			for (const {correlationId} of inputs) await this.recordFailedIdentification(correlationId);
			return;
		}
		for (const result of results) {
			const merchant = byId.get(result.correlationId)!;
			// A payment service the statement names on its own shows its own logo.
			const named = result.kind === 'BUSINESS' || result.kind === 'PAYMENT_SERVICE';
			const status = named && result.brand ? IDENTIFIED : NONE;
			const domain = toMerchantDomain(result.domain);
			const logo = status === IDENTIFIED && domain ? await this.findOrCreateLogo(domain) : null;
			const company = status === IDENTIFIED ? await this.identifiedCompany(result, merchant.accountId) : null;
			await this.dataSource.transaction(async (manager) => {
				const {affected} = await manager.update(
					Merchant,
					{id: merchant.id, accountId: merchant.accountId, status: PENDING},
					{
						status,
						kind: result.kind,
						brand: result.brand,
						company,
						domain,
						domainConfident: !!domain && result.domainConfident,
						logoId: logo?.id ?? null,
						retryAfter: null,
					},
				);
				// Recurring detection reads the kind and reuses its stored result until the owner's history version
				// changes, so a changed kind adds a note to that version.
				if (affected && merchant.kind !== result.kind)
					await manager.query(
						`INSERT INTO "bank_history_changes" ("accountId", "transactionId") VALUES ($1, txid_current())
						ON CONFLICT DO NOTHING`,
						[merchant.accountId],
					);
			});
			if (logo?.status === PENDING) await this.enqueueLogo(logo.id);
		}
	}

	/**
	 * The homepage's names are the evidence that the domain belongs to the brand, so names and image are stored
	 * together. A logo without a loaded homepage shows only for a domain the model was sure of.
	 */
	async fetchLogo(logoId: string): Promise<void> {
		if (!this.canAcquire()) return;
		const logo = await this.logos.findOneBy({id: logoId});
		if (!logo || (logo.retryAfter && logo.retryAfter > new Date())) return;
		// A domain stored before identification checked it is never looked up, and is not picked up again.
		if (!toMerchantDomain(logo.domain)) {
			await this.logos.update(logo.id, {status: MISSING, attempts: 0, retryAfter: null});
			return;
		}
		const origin = `https://${logo.domain}/`;
		const homepage = await this.fetcher
			.fetch(origin, {accept: 'text/html,application/xhtml+xml', maxBytes: HOMEPAGE_BYTES, truncate: true})
			.then(
				(page) => parseHomepage(page.bytes.toString('utf8'), page.url),
				() => null,
			);
		const keepConfirmed = !homepage && logo.status === READY && logo.homepageLoaded;
		let icon: (MerchantLogoImage & {source: string}) | null = null;
		let askLogoDevAfterMs: number | null = null;
		const larger = (candidate: (MerchantLogoImage & {source: string}) | null) => {
			if (candidate && candidate.size > (icon?.size ?? 0)) icon = candidate;
		};
		if (!homepage?.parked) {
			// logo.dev does not need the homepage, so a confirmed logo is still renewed from it.
			const logoDev = await this.logoDev.findLogo(logo.domain);
			if (logoDev.status === 'later') askLogoDevAfterMs = logoDev.retryAfterMs;
			if (logoDev.status === 'found' && logoDev.size >= MIN_ICON_SIZE) {
				const image = await this.fetchIconFrom(logoDev.url);
				// The download is enlarged to a fixed size, so the original's size is the one that counts.
				if (image) icon = {...image, size: logoDev.size, source: logoDev.url.split('?')[0]};
			}
			// A refresh without the homepage only takes a logo at least as sharp as the confirmed one it has.
			if (keepConfirmed && (icon?.size ?? 0) < (logo.sourceSize ?? 0)) icon = null;
			// The site's own icons, then the favicon service's, when logo.dev has no large logo: the largest wins.
			// A site that refuses its homepage often still serves its icons at the conventional paths.
			if (!keepConfirmed && (icon?.size ?? 0) < MERCHANT_LOGO_SIZE)
				larger(await this.fetchSiteIcon(homepage, origin));
			if (!keepConfirmed && (icon?.size ?? 0) < MERCHANT_LOGO_SIZE)
				larger(await this.fetchIconFrom(`${FAVICON_SERVICE_URL}${logo.domain}.ico`));
		}
		const now = new Date();
		if (icon) {
			// Without its homepage the site is read again sooner, so its own names can confirm it; when logo.dev could
			// not answer yet, it is asked again when it said.
			const refreshMs = askLogoDevAfterMs ?? (homepage ? READY_REFRESH_MS : MISSING_RECHECK_MS);
			const version = createHash('sha256').update(icon.png).digest('hex');
			await this.logos.update(logo.id, {
				status: READY,
				image: icon.png,
				version,
				mainColor: await this.findColor(logo.id, icon.png),
				mainColorVersion: version,
				sourceUrl: icon.source,
				sourceSize: icon.size,
				monochrome: icon.monochrome,
				homepageLoaded: !!homepage || keepConfirmed,
				siteNames: homepage?.names ?? (keepConfirmed ? logo.siteNames : []),
				attempts: 0,
				fetchedAt: now,
				retryAfter: new Date(now.getTime() + refreshMs),
			});
			return;
		}
		const attempts = logo.attempts + 1;
		const exhausted = attempts >= MAX_ATTEMPTS || homepage?.parked;
		await this.logos.update(logo.id, {
			status: failedFetchStatus(logo, homepage?.parked, exhausted),
			attempts: exhausted ? 0 : attempts,
			fetchedAt: now,
			// When logo.dev could not answer yet, it is asked again when it said.
			retryAfter: new Date(
				now.getTime() + (askLogoDevAfterMs ?? (exhausted ? MISSING_RECHECK_MS : RETRY_DELAYS_MS[attempts - 1])),
			),
		});
	}

	/**
	 * Works out the colour of a few stored logos that have none for their current image, then queues itself while more
	 * remain. A logo without a usable colour is marked as done too, so the fill-in ends, and a stopped one goes on from
	 * where it was.
	 */
	async fillColors(): Promise<void> {
		if (!this.isEnabled()) return;
		const logos = await this.logos
			.createQueryBuilder('logo')
			.select(['logo.id', 'logo.version'])
			.where('logo.status = :ready AND logo.version IS NOT NULL', {ready: READY})
			.andWhere('logo.mainColorVersion IS DISTINCT FROM logo.version')
			.limit(COLOR_BATCH_SIZE)
			.getMany();
		for (const {id, version} of logos) {
			const stored = await this.logos.findOne({select: {id: true, image: true}, where: {id, version: version!}});
			// Replaced since it was listed, which brought its own colour.
			if (!stored) continue;
			const mainColor = stored.image && (await this.findColor(id, stored.image));
			await this.logos.update({id, version: version!}, {mainColor, mainColorVersion: version});
		}
		if (logos.length === COLOR_BATCH_SIZE) await this.enqueueSafely(FILL_MERCHANT_LOGO_COLORS_JOB);
	}

	async getLogoUrls(...query: Parameters<MerchantLogoService['getLogos']>): Promise<Map<string, string>> {
		const logos = await this.getLogos(...query);
		return new Map([...logos].map(([id, {url}]) => [id, url]));
	}

	/** Own transfers and currency exchanges move the owner's own money, so they never show a merchant's logo. */
	async getLogos(
		accountId: string,
		transactions: readonly Pick<
			BankTransaction,
			'id' | 'merchantKey' | 'ownTransferEvidence' | 'financialEventType'
		>[],
	): Promise<Map<string, {url: string; color: string | null}>> {
		const shown = new Map<string, {url: string; color: string | null}>();
		if (!this.isEnabled()) return shown;
		const merchantRows = transactions.filter(
			({ownTransferEvidence, financialEventType}) => !ownTransferEvidence && !financialEventType,
		);
		const keys = [...new Set(merchantRows.map(({merchantKey}) => getMerchantKeyName(merchantKey)))].filter(
			(key): key is string => key !== null,
		);
		if (!keys.length) return shown;
		// The listed merchants, plus the owner's other merchants with a logo, which may share a brand with them.
		const merchants = await this.merchants
			.createQueryBuilder('merchant')
			.leftJoinAndSelect('merchant.logo', 'logo')
			.where('merchant.accountId = :accountId AND merchant.status = :identified', {
				accountId,
				identified: IDENTIFIED,
			})
			.andWhere(
				new Brackets((query) =>
					query.where('merchant.key IN (:...keys)', {keys}).orWhere('logo.status = :ready', {ready: READY}),
				),
			)
			.getMany();
		const chosen = chooseMerchantLogos(merchants);
		const colors = new Map(
			merchants.flatMap(({logo}) =>
				logo && logo.mainColorVersion === logo.version ? [[logo.id, logo.mainColor] as const] : [],
			),
		);
		for (const transaction of merchantRows) {
			const key = getMerchantKeyName(transaction.merchantKey);
			const logo = key ? chosen.get(key) : undefined;
			if (logo)
				shown.set(transaction.id, {
					url: logoPath(logo.id, logo.version),
					color: colors.get(logo.id) ?? null,
				});
		}
		return shown;
	}

	/** The PNG for a logo one of the owner's merchants shows; anything else is not found. */
	async getLogoImage(accountId: string, logoId: string, version: string): Promise<Buffer> {
		if (!this.isEnabled()) throw new NotFoundException(MERCHANT_LOGO_NOT_FOUND);
		const logo = await this.logos
			.createQueryBuilder('logo')
			.addSelect('logo.image')
			.innerJoin(Merchant, 'merchant', 'merchant."logoId" = logo.id')
			.where('logo.id = :logoId AND logo.version = :version AND logo.status = :ready', {
				logoId,
				version,
				ready: READY,
			})
			.andWhere('merchant."accountId" = :accountId AND merchant.status = :identified', {
				accountId,
				identified: IDENTIFIED,
			})
			.getOne();
		if (!logo?.image) throw new NotFoundException(MERCHANT_LOGO_NOT_FOUND);
		return logo.image;
	}

	private async addMerchants(accountId: string, transactionIds?: readonly string[]): Promise<void> {
		await this.dataSource.query(
			// The lateral name is the SQL form of getMerchantKeyName.
			`INSERT INTO merchants ("accountId", key)
			SELECT DISTINCT c."accountId", merchant.name
			FROM bank_transactions t
			JOIN bank_accounts a ON a.id = t."bankAccountId"
			JOIN bank_connections c ON c.id = a."bankConnectionId"
			CROSS JOIN LATERAL (SELECT substring(t."merchantKey" from position(':' in t."merchantKey") + 1) AS name) merchant
			WHERE c."accountId" = $1 AND ($2::uuid[] IS NULL OR t.id = ANY($2::uuid[]))
				AND t."ownTransferEvidence" IS NULL AND t."financialEventType" IS NULL
				AND merchant.name <> ''
			ON CONFLICT ("accountId", key) DO NOTHING`,
			[accountId, transactionIds ?? null],
		);
	}

	private async enqueuePendingIdentifications(accountId?: string): Promise<void> {
		const pending = await this.merchants.find({
			select: {id: true, accountId: true},
			where: {
				...(accountId && {accountId}),
				status: PENDING,
				retryAfter: Or(IsNull(), LessThanOrEqual(new Date())),
			},
			order: {id: 'ASC'},
		});
		// Each batch holds one owner's merchants, so the model never sees another account's names.
		const byOwner = new Map<string, Merchant[]>();
		for (const merchant of pending) {
			const owned = byOwner.get(merchant.accountId) ?? [];
			owned.push(merchant);
			byOwner.set(merchant.accountId, owned);
		}
		for (const batch of [...byOwner.values()].flatMap((owned) => chunkArray(owned, BATCH_SIZE))) {
			const merchantIds = batch.map(({id}) => id);
			await this.queue.add(
				IDENTIFY_MERCHANTS_JOB,
				{merchantIds},
				{
					jobId: `identify-${createHash('sha256').update(merchantIds.join(',')).digest('hex').slice(0, 32)}`,
					removeOnComplete: true,
					removeOnFail: true,
				},
			);
		}
	}

	/** Declared icon sizes are often wrong, so every smaller icon is tried. */
	private async fetchSiteIcon(
		homepage: Homepage | null,
		origin: string,
	): Promise<(MerchantLogoImage & {source: string}) | null> {
		const manifest = homepage?.manifest
			? await this.fetcher
					.fetch(toPublicHttpsUrl(homepage.manifest.replace(/^http:/i, 'https:')).href, {
						accept: 'application/manifest+json,application/json',
						maxBytes: MANIFEST_BYTES,
					})
					.then(
						(response) =>
							parseManifestIcons(response.bytes.toString('utf8'), response.url, new URL(origin).hostname),
						() => [],
					)
			: [];
		let best: (MerchantLogoImage & {source: string}) | null = null;
		for (const url of iconCandidates(homepage, origin, manifest)) {
			const icon = await this.fetchIconFrom(url);
			if (icon && icon.size > (best?.size ?? 0)) best = icon;
			if ((best?.size ?? 0) >= MERCHANT_LOGO_SIZE) break;
		}
		return best;
	}

	/** Sites often declare icons they no longer serve. */
	private async fetchIconFrom(url: string): Promise<(MerchantLogoImage & {source: string}) | null> {
		try {
			const response = await this.fetcher.fetch(toPublicHttpsUrl(url).href, {
				accept: 'image/*',
				maxBytes: ICON_BYTES,
			});
			if (isPlatformDefaultIcon(response.url)) return null;
			return {...(await encodeMerchantLogo(response.bytes)), source: response.url};
		} catch {
			return null;
		}
	}

	/** An image that can't be read has no colour, and is not tried again until the logo changes. */
	private async findColor(logoId: string, image: Buffer): Promise<string | null> {
		try {
			return await findLogoColor(image);
		} catch (error) {
			this.logger.warn(`Merchant logo ${logoId} has no readable colour: ${safeErrorName(error)}`);
			return null;
		}
	}

	private async enqueueSafely(jobName: string): Promise<void> {
		try {
			await this.queue.add(jobName, {}, {removeOnComplete: true, removeOnFail: true});
		} catch (error) {
			this.logger.warn(`Merchant logo job ${jobName} enqueue failed: ${safeErrorName(error)}`);
		}
	}

	private async enqueueLogo(logoId: string): Promise<void> {
		await this.queue.add(
			FETCH_MERCHANT_LOGO_JOB,
			{logoId},
			{jobId: `logo-${logoId}`, removeOnComplete: true, removeOnFail: true},
		);
	}

	/**
	 * A payment service moved someone else's money: it keeps its own brand even when a business of that brand recorded
	 * another company.
	 */
	private async identifiedCompany(result: MerchantIdentification, accountId: string): Promise<string | null> {
		if (result.kind === 'PAYMENT_SERVICE') return result.brand;
		return this.toCompany(accountId, result.brand!, result.company);
	}

	private async findOrCreateLogo(domain: string): Promise<MerchantLogo> {
		await this.logos.createQueryBuilder().insert().values({domain}).orIgnore().execute();
		return this.logos.findOneByOrFail({domain});
	}

	/**
	 * One brand has one company per owner, the first one recorded, because the model can name a different company for
	 * another key of the same brand, which would split its spending. Brands match as grouping does, by lowercased
	 * trimmed name.
	 */
	private async toCompany(accountId: string, brand: string, proposed: string | null): Promise<string> {
		const [sibling]: Array<{company: string}> = await this.dataSource.query(
			`SELECT "company" FROM merchants
			WHERE "accountId" = $1 AND "status" = $2 AND "company" IS NOT NULL AND lower(btrim("brand")) = lower(btrim($3))
			ORDER BY "createdAt", "id"
			LIMIT 1`,
			[accountId, IDENTIFIED, brand],
		);
		return sibling?.company ?? proposed ?? brand;
	}

	private async recordFailedIdentification(merchantId: string): Promise<void> {
		const merchant = await this.merchants.findOneBy({id: merchantId, status: PENDING});
		if (!merchant) return;
		const attempts = merchant.attempts + 1;
		await this.merchants.update(
			{id: merchantId, status: PENDING},
			attempts >= MAX_ATTEMPTS
				? {status: NONE, attempts}
				: {attempts, retryAfter: new Date(Date.now() + RETRY_DELAYS_MS[attempts - 1])},
		);
	}

	/** Only what the categorization web search would see: no amounts, dates or references. */
	private async toIdentificationInput(
		merchant: Merchant,
	): Promise<MerchantIdentificationInput | typeof WAITING | null> {
		const rows = await this.transactions
			.createQueryBuilder('transaction')
			.innerJoinAndSelect('transaction.bankAccount', 'bankAccount')
			.innerJoinAndSelect('bankAccount.bankConnection', 'connection')
			.where('connection.accountId = :accountId', {accountId: merchant.accountId})
			.andWhere('transaction."merchantKey" IN (:...keys)', {keys: getMerchantKeysForName(merchant.key)})
			.andWhere('transaction."ownTransferEvidence" IS NULL AND transaction."financialEventType" IS NULL')
			.orderBy('transaction.bookingDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.createdAt', 'DESC')
			.getMany();
		if (rows.length > 0 && rows.every(({categoryWaitingUntil}) => categoryWaitingUntil !== null)) return WAITING;
		// Filter before taking the recent sample so older business evidence on the same key remains eligible.
		const candidates = rows.filter((row) => !isTransferDescriptionMerchantKey(row)).slice(0, 20);
		const [newest] = candidates;
		if (!newest) return null;
		const input = toBankTransactionCategorizationInput({
			...newest,
			aspspName: newest.bankAccount.bankConnection.aspspName,
		});
		const name = toMerchantIdentificationName(input);
		if (!name) return null;
		const searchSourceDomains = [
			...new Set(candidates.flatMap((row) => row.categorySearchTrace?.sourceDomains ?? [])),
		];
		return {
			correlationId: merchant.id,
			name,
			location: toCategorizationSearch(input)?.merchantLocation ?? null,
			transactionType: input.transactionType,
			direction: input.direction,
			searchSourceDomains,
		};
	}
}
